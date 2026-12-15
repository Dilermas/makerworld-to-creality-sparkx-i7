#!/usr/bin/env python3
"""Gera assets/ck/k2 a partir do Creality Print instalado.

    python3 tools/gerar_perfis_k2.py

O Creality Print nao grava projeto pela linha de comando (so fatia), entao o
metodo e outro em relacao as extensoes da Kobra X e da Creator 5:

  1. tools/ref/project_settings_k2pro_0.4_6fil.config e o project_settings.config
     de um projeto salvo pela JANELA do Creality Print (K2 Pro, bico 0.4,
     0.20mm Standard, 6 x Hyper PLA). Ele diz quais chaves um projeto tem, em
     que ordem e em que formato (texto ou lista), e o valor padrao do programa
     nas chaves que nenhum perfil define.
  2. Os valores de cada impressora / processo / filamento saem dos perfis de
     sistema do fatiador (resolvendo "inherits") e sao postos no formato do
     projeto de referencia.

Para a combinacao padrao o resultado e identico ao projeto de referencia
(o script confere isso e para se nao for), fora o que o projeto de referencia
marca como alterado em different_settings_to_system.

Ao atualizar o Creality Print: salvar um projeto novo igual ao descrito acima,
trocar o arquivo em tools/ref e rodar de novo.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

MODELS = ['Creality K2', 'Creality K2 Pro', 'Creality K2 Plus', 'Creality K2 SE']
MODEL_RE = '(' + '|'.join(re.escape(m) for m in sorted(MODELS, key=len, reverse=True)) + ')'
HERE = os.path.dirname(os.path.abspath(__file__))
REF = os.path.join(HERE, 'ref', 'project_settings_k2pro_0.4_6fil.config')
REF_FILAMENTS = 6

# chaves de estado do projeto (o conversor monta; nao sao "perfil")
STATE_KEYS = {
    'different_settings_to_system', 'inherits_group', 'print_settings_id',
    'printer_settings_id', 'filament_settings_id', 'filament_colour',
    'filament_ids', 'name', 'from', 'version', 'print_compatible_printers',
    'filament_multi_colour', 'filament_colour_type', 'filament_map',
    'flush_volumes_matrix', 'flush_volumes_vector', 'transmittance_matrix',
}
# chaves que so existem nos arquivos de perfil
PROFILE_META = {
    'name', 'inherits', 'from', 'type', 'setting_id', 'instantiation', 'filament_id',
    'compatible_printers', 'compatible_prints', 'nozzle_diameter_list',
}
# o fatiador calcula sozinho ao montar o projeto: fica o valor do projeto de referencia
COMPUTED = {'creality_flush_time'}
# chaves de projeto que dependem do bico, mas nao estao no arquivo da impressora
MACHINE_EXTRA = {'printer_profile_version'}
# o fatiador grava sempre com '%', mesmo quando o perfil traz so o numero
PERCENT_KEYS = {'filament_retract_before_wipe', 'retract_before_wipe', 'sparse_infill_density',
                'infill_wall_overlap', 'ironing_flow', 'accel_to_decel_factor'}


def find_profiles():
    cands = [
        '/Applications/Creality Print.app/Contents/Resources/profiles',
        os.path.expandvars(r'%ProgramFiles%\Creality\Creality Print 7.3\resources\profiles'),
    ]
    return next((p for p in cands if os.path.isdir(p)), cands[0])


def slug(name):
    return re.sub(r'[^A-Za-z0-9.+-]+', '_', name).strip('_') + '.json'


def load(path):
    with open(path, encoding='utf-8-sig') as fh:
        return json.load(fh)


def dump(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
        fh.write('\n')


def unquote(s):
    s = str(s)
    return s[1:-1] if len(s) >= 2 and s[0] == '"' and s[-1] == '"' else s


def to_shape(key, value, ref_value):
    """Poe o valor do perfil no formato que a chave tem dentro de um projeto."""
    if isinstance(ref_value, list):
        if isinstance(value, list):
            out = [unquote(v) for v in value]
        else:
            text = unquote(value)
            if ';' in text and key.endswith('_model'):
                out = text.split(';')
                if out and out[-1].strip() == '':
                    out = out[:-1]
                # cada ponto vem entre aspas e com a quebra de linha escrita por extenso
                out = [(v[1:-1] if len(v) > 1 and v[0] == v[-1] == '"' else v).replace('\\n', '\n') for v in out]
            elif ',' in text and not re.search(r'[A-Za-z ]{3,}', text):
                out = text.split(',')
            else:
                out = [text]
        if key in PERCENT_KEYS:
            out = [v + '%' if re.fullmatch(r'[0-9.]+', v) else v for v in out]
        return out
    if isinstance(value, list):
        value = value[0] if value else ''
    value = str(value)
    if key in PERCENT_KEYS and re.fullmatch(r'[0-9.]+', value):
        value += '%'
    if key == 'e_step_dist':
        try:
            value = '%.6g' % float(value)
        except ValueError:
            pass
    return value


CUBE = [(0, 0, 0), (20, 0, 0), (20, 20, 0), (0, 20, 0), (0, 0, 20), (20, 0, 20), (20, 20, 20), (0, 20, 20)]
FACES = [(0, 2, 1), (0, 3, 2), (4, 5, 6), (4, 6, 7), (0, 1, 5), (0, 5, 4),
         (1, 2, 6), (1, 6, 5), (2, 3, 7), (2, 7, 6), (3, 0, 4), (3, 4, 7)]


class Slicer:
    """Fatia um cubo pela linha de comando e le as configuracoes do fim do G-code.

    Serve para saber o valor padrao do programa nas chaves que um perfil nao
    define (o projeto de referencia so mostra os valores da combinacao padrao).
    """

    def __init__(self, exe):
        self.exe, self.n, self.cache, self.flatten = exe, 0, {}, None
        self.work = tempfile.mkdtemp(prefix='cx-perfis-')
        self.stl = os.path.join(self.work, 'cubo.stl')
        with open(self.stl, 'w') as o:
            o.write('solid c\n')
            for face in FACES:
                o.write('facet normal 0 0 0\nouter loop\n')
                for i in face:
                    o.write('vertex %d %d %d\n' % CUBE[i])
                o.write('endloop\nendfacet\n')
            o.write('endsolid c\n')

    def config(self, machine, process, filament, retry=True):
        key = (machine, process, filament)
        if key in self.cache:
            return self.cache[key]
        self.n += 1
        out = os.path.join(self.work, 'o%d' % self.n)
        os.makedirs(out)
        subprocess.run([self.exe, '--cli', '--debug', '1', '--datadir', os.path.join(self.work, 'data'),
                        '--load-settings', f'{machine};{process}', '--load-filaments', filament,
                        '--slice', '0', '--need-gcode-file', '--outputdir', out, self.stl],
                       capture_output=True, text=True, timeout=300)
        gcode = os.path.join(out, 'plate_1.gcode')
        if not os.path.isfile(gcode):
            # ex.: ABS nao aceita a mesa padrao da linha de comando (Cool Plate):
            # tenta de novo com o processo achatado e a mesa texturizada
            if retry and self.flatten:
                flat = dict(self.flatten(process))
                flat.pop('inherits', None)
                flat['curr_bed_type'] = 'Textured PEI Plate'
                alt = os.path.join(self.work, 'processo_%d.json' % self.n)
                with open(alt, 'w', encoding='utf-8') as fh:
                    json.dump(flat, fh)
                self.cache[key] = self.config(machine, alt, filament, retry=False)
                return self.cache[key]
            print('aviso: o fatiador nao fatiou com', os.path.basename(process), '/', os.path.basename(filament))
            self.cache[key] = None
            return None
        cfg, on = {}, False
        with open(gcode, encoding='utf-8', errors='replace') as fh:
            for line in fh:
                if 'CONFIG_BLOCK_START' in line:
                    on = True
                elif 'CONFIG_BLOCK_END' in line:
                    break
                elif on and line.startswith('; ') and ' = ' in line:
                    k, v = line[2:].rstrip('\n').split(' = ', 1)
                    cfg[k] = v
        shutil.rmtree(out, ignore_errors=True)
        self.cache[key] = cfg
        return cfg


def from_gcode(text, ref_value):
    """Valor do bloco de configuracao do G-code no formato do projeto."""
    if isinstance(ref_value, list):
        if '"' in text:
            return [m.replace('\\n', '\n') for m in re.findall(r'"((?:[^"\\]|\\.)*)"', text)]
        return text.split(';' if ';' in text else ',') if text != '' else []
    return text.replace('\\n', '\n')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--perfis', default=find_profiles())
    ap.add_argument('--fatiador', default='/Applications/Creality Print.app/Contents/MacOS/CrealityPrint')
    ap.add_argument('--saida', default=os.path.join(HERE, '..', 'assets', 'ck', 'k2'))
    args = ap.parse_args()

    vendor = os.path.join(args.perfis, 'Creality')
    vendor_index = load(os.path.join(args.perfis, 'Creality.json'))
    out = os.path.abspath(args.saida)
    ref = load(REF)

    idx = {}
    for kind in ('machine', 'process', 'filament'):
        idx[kind] = {}
        for name in sorted(os.listdir(os.path.join(vendor, kind))):
            if not name.endswith('.json'):
                continue
            try:
                d = load(os.path.join(vendor, kind, name))
            except ValueError:
                continue
            if 'name' in d:
                idx[kind][d['name']] = d

    def resolve(kind, name):
        d = idx[kind][name]
        base = resolve(kind, d['inherits']) if d.get('inherits') else {}
        res = dict(base)
        res.update(d)
        return res

    machines_raw = [resolve('machine', n) for n in idx['machine']
                    if re.fullmatch(MODEL_RE + r' [0-9.]+ nozzle', n)]
    if not machines_raw:
        sys.exit(f'Nenhum perfil da familia K2 em {vendor}')
    processes_raw = [resolve('process', n) for n in idx['process'] if re.search('@' + MODEL_RE + r' [0-9.]+ nozzle$', n)]
    filaments_raw = [resolve('filament', n) for n in idx['filament'] if re.search('@' + MODEL_RE + r' [0-9.]+ nozzle$', n)]

    # alguns perfis de fabrica trazem o padrao incompleto ("Hyper PLA ", " @Creality K2 0.2 nozzle")
    for m in machines_raw:
        df = m.get('default_filament_profile')
        df = df[0] if isinstance(df, list) else df
        if df not in idx['filament']:
            df = 'Hyper PLA @' + m['name']
        m['default_filament_profile'] = [df]
        if m.get('default_print_profile') not in idx['process']:
            own = sorted(n for n in idx['process'] if n.endswith(' Standard @' + m['name']))
            m['default_print_profile'] = own[len(own) // 2] if len(own) > 2 else own[0]
            print('padrao de processo corrigido:', m['name'], '->', m['default_print_profile'])

    profile_machine_keys = set().union(*machines_raw) - PROFILE_META
    profile_filament_keys = set().union(*filaments_raw) - PROFILE_META
    profile_process_keys = set().union(*processes_raw) - PROFILE_META

    # listas com uma posicao por filamento
    per_filament_all = {k for k, v in ref.items()
                        if isinstance(v, list) and len(v) == REF_FILAMENTS and k not in STATE_KEYS}
    filament_keys = sorted(k for k in per_filament_all if k in profile_filament_keys)
    # uma posicao por filamento, mas o valor vem do processo / e fixo
    uniform_keys = sorted(per_filament_all - set(filament_keys))
    machine_keys = sorted(k for k in ref if (k in profile_machine_keys or k in MACHINE_EXTRA)
                          and k not in per_filament_all and k not in STATE_KEYS)
    machine_set = set(machine_keys)
    process_keys = sorted(k for k in ref if k not in machine_set and k not in per_filament_all
                          and k not in STATE_KEYS)

    # versao do pacote de perfis de cada bico (o fatiador baixa esta lista da Creality)
    show_version = {}
    for cand in (os.path.join(vendor, 'machineList.json'),
                 os.path.expanduser('~/Library/Application Support/Creality/Creality Print/7.3/system/Creality/machineList.json'),
                 os.path.expandvars(r'%APPDATA%\Creality\Creality Print\7.3\system\Creality\machineList.json')):
        if os.path.isfile(cand):
            def walk(o):
                if isinstance(o, dict):
                    if 'Creality ' + str(o.get('name')) in MODELS and o.get('showVersion'):
                        for nz in o.get('nozzleDiameter') or []:
                            show_version[('Creality ' + o['name'], str(nz))] = o['showVersion']
                    for v in o.values():
                        walk(v)
                elif isinstance(o, list):
                    for v in o:
                        walk(v)
            walk(load(cand))
            break

    slicer = Slicer(args.fatiador)
    slicer.flatten = lambda path: resolve('process', load(path)['name'])
    file_of = {kind: {} for kind in idx}
    for kind in idx:
        for fname in os.listdir(os.path.join(vendor, kind)):
            if fname.endswith('.json'):
                try:
                    file_of[kind][load(os.path.join(vendor, kind, fname)).get('name')] = os.path.join(vendor, kind, fname)
                except ValueError:
                    pass
    m_ref = resolve('machine', ref['printer_settings_id'])
    p_ref = resolve('process', ref['print_settings_id'])
    f_ref = resolve('filament', ref['filament_settings_id'][0])
    base_cfg = None
    fallbacks = []

    def program_default(k, own, combo, label):
        """Chave que o perfil nao define mas o perfil padrao define: valor do programa."""
        nonlocal base_cfg
        if base_cfg is None:
            base_cfg = slicer.config(file_of['machine'][ref['printer_settings_id']],
                                     file_of['process'][ref['print_settings_id']],
                                     file_of['filament'][ref['filament_settings_id'][0]])
        cfg = slicer.config(*combo)
        if cfg and k in cfg and k in base_cfg and cfg[k] != base_cfg[k]:
            v = from_gcode(cfg[k], ref[k])
            fallbacks.append((label, k, v))
            return v
        return ref[k]

    def default_filament_of(m):
        d = m.get('default_filament_profile')
        return d[0] if isinstance(d, list) else d

    def model_of(machine_name):
        return re.fullmatch(MODEL_RE + r' [0-9.]+ nozzle', machine_name).group(1)

    def flat_machine(m):
        res = {}
        for k in machine_keys:
            if k == 'printer_profile_version':
                nz = m['nozzle_diameter'][0] if isinstance(m['nozzle_diameter'], list) else m['nozzle_diameter']
                res[k] = show_version.get((model_of(m['name']), str(nz)), ref[k])
                continue
            if k in COMPUTED or k not in m:
                res[k] = ref[k]
                continue
            v = to_shape(k, m[k], ref[k])
            if isinstance(v, list) and isinstance(ref[k], list) and len(v) == 1 and len(ref[k]) > 1:
                v = v * len(ref[k])       # ex.: limites da maquina (normal / silencioso)
            res[k] = v
        return res

    def flat_process(p, machine):
        res = {}
        combo = (file_of['machine'][machine['name']], file_of['process'][p['name']],
                 file_of['filament'][default_filament_of(machine)])
        for k in process_keys:
            if k in COMPUTED:
                res[k] = ref[k]
            elif k in p:
                res[k] = to_shape(k, p[k], ref[k])
            elif k in p_ref:
                res[k] = program_default(k, p, combo, p['name'])
            else:
                res[k] = ref[k]
        for k in uniform_keys:
            v = to_shape(k, p[k], ref[k]) if k in p else ref[k]
            res[k] = [v[0] if isinstance(v, list) and v else v]
        return res

    def flat_filament(f, machine):
        res = {}
        combo = (file_of['machine'][machine['name']], file_of['process'][machine['default_print_profile']],
                 file_of['filament'][f['name']])
        for k in filament_keys:
            if k in f:
                v = to_shape(k, f[k], ref[k])
            elif k in f_ref:
                v = program_default(k, f, combo, f['name'])
            else:
                v = ref[k]
            res[k] = v[0] if isinstance(v, list) and v else (v if not isinstance(v, list) else '')
        # o grafico fluxo x temperatura e do filamento, mas no projeto e um texto so
        if 'material_flow_temp_graph' in idx['filament'].get(f['name'], {}) or \
                any('material_flow_temp_graph' in idx['filament'][n] for n in chain('filament', f['name'])):
            res['__material_flow_temp_graph'] = str(f.get('material_flow_temp_graph', ''))
        return res

    def chain(kind, name):
        names = []
        while name:
            names.append(name)
            name = idx[kind][name].get('inherits')
        return names

    if os.path.isdir(out):
        shutil.rmtree(out)
    machines, processes, filaments = [], [], []

    for m in sorted(machines_raw, key=lambda d: d['name']):
        name = m['name']
        nozzle = str(m['nozzle_diameter'][0] if isinstance(m['nozzle_diameter'], list) else m['nozzle_diameter'])
        rel = 'machine/' + slug(name)
        fm = flat_machine(m)
        dump(os.path.join(out, rel), fm)
        default_filament = m.get('default_filament_profile')
        if isinstance(default_filament, list):
            default_filament = default_filament[0]
        machines.append({
            'name': name, 'model': model_of(name), 'nozzle': nozzle, 'file': rel,
            'printableArea': fm.get('printable_area'),
            'printableHeight': fm.get('printable_height'),
            'defaultProcess': m.get('default_print_profile'),
            'defaultFilament': default_filament,
            'defaultBedType': load(os.path.join(vendor, 'machine', model_of(name) + '_model.json')).get('default_bed_type') or ref.get('curr_bed_type'),
        })

    machine_names = [m['name'] for m in machines]
    fixed = {m['name']: m for m in machines_raw}
    for p in sorted(processes_raw, key=lambda d: d['name']):
        compat = [n for n in (p.get('compatible_printers') or []) if n in machine_names]
        if not compat:
            compat = [n for n in machine_names if p['name'].endswith('@' + n)]
        if not compat:
            continue
        rel = 'process/' + slug(p['name'])
        fp = flat_process(p, fixed[compat[0]])
        dump(os.path.join(out, rel), fp)
        processes.append({
            'name': p['name'], 'layerHeight': str(fp.get('layer_height')),
            'standard': ' Standard @' in p['name'],
            'compatiblePrinters': compat, 'file': rel,
        })

    for f in sorted(filaments_raw, key=lambda d: d['name']):
        compat = [n for n in (f.get('compatible_printers') or []) if n in machine_names]
        if not compat:
            continue
        rel = 'filament/' + slug(f['name'])
        ff = flat_filament(f, fixed[compat[0]])
        dump(os.path.join(out, rel), ff)
        filaments.append({
            'name': f['name'], 'base': f['name'].split(' @')[0],
            'type': str(ff.get('filament_type', '')),
            'vendor': str(ff.get('filament_vendor', '')),
            'filamentId': str(f.get('filament_id', '')),
            'compatiblePrinters': compat, 'file': rel,
        })

    index = {
        'generatedFrom': {
            'slicer': 'Creality Print',
            'profilesVersion': vendor_index.get('version'),
            'application': 'Creality_Print V%s Release' % ref.get('version'),
            'projectVersion': ref.get('version'),
            'profileVersion': ref.get('printer_profile_version'),
        },
        'machines': machines,
        'processes': processes,
        'filaments': filaments,
        'keys': {
            'machine': machine_keys,
            'process': process_keys,
            'filament': filament_keys,
            'uniformPerFilament': uniform_keys,
            'projectOrder': list(ref.keys()),
        },
    }
    dump(os.path.join(out, 'index.json'), index)

    # ---- conferencia: a combinacao padrao tem de reproduzir o projeto de referencia
    m0 = next(m for m in machines if m['name'] == ref['printer_settings_id'])
    mach = load(os.path.join(out, m0['file']))
    proc = load(os.path.join(out, 'process', slug(ref['print_settings_id'])))
    fil = load(os.path.join(out, 'filament', slug(ref['filament_settings_id'][0])))
    built = dict(mach)
    built.update(proc)
    for k in uniform_keys:
        built[k] = [proc[k][0]] * REF_FILAMENTS
    for k in filament_keys:
        built[k] = [fil[k]] * REF_FILAMENTS
    if '__material_flow_temp_graph' in fil:
        built['material_flow_temp_graph'] = fil['__material_flow_temp_graph']
    changed = set(str((ref.get('different_settings_to_system') or [''])[0]).split(';'))
    diffs = [k for k in ref if k not in STATE_KEYS and k not in changed and built.get(k) != ref[k]]
    for k in diffs:
        print('DIFERENTE do projeto de referencia:', k, json.dumps(built.get(k))[:100], '|', json.dumps(ref[k])[:100])

    for label, k, v in fallbacks:
        print('valor padrao do programa:', label, '|', k, '=', json.dumps(v)[:60])
    shutil.rmtree(slicer.work, ignore_errors=True)
    print(index['generatedFrom'])
    print(f'maquinas {len(machines)} | processos {len(processes)} | filamentos {len(filaments)}')
    print('combinacao padrao identica ao projeto de referencia' if not diffs else '')
    print(f'chaves: maquina {len(machine_keys)}, processo {len(process_keys)}, '
          f'por filamento {len(filament_keys)}, uniformes {len(uniform_keys)}')
    if diffs:
        sys.exit(f'{len(diffs)} chave(s) nao reproduzem o projeto de referencia')


if __name__ == '__main__':
    main()
