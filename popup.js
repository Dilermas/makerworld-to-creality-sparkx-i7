(() => {
  'use strict';
  const PT = /^pt/i.test(navigator.language || '');
  const select = document.getElementById('printerModel');
  const saved = document.getElementById('saved');
  if (!PT) {
    document.documentElement.lang = 'en';
    document.getElementById('lblModel').textContent = 'My printer';
    document.getElementById('more').textContent = 'More options';
  }
  document.getElementById('brand').textContent = CK_BRAND.vendor;
  select.replaceChildren(...CK_BRAND.models.map((m) => {
    const o = document.createElement('option');
    o.value = m.id;
    o.textContent = `${m.label} (${m.bed})`;
    return o;
  }));
  chrome.storage.sync.get({ printerModel: CK_BRAND.defaultModel }, (r) => {
    select.value = ckBrandModel(r.printerModel).id;
  });
  select.addEventListener('change', () => {
    chrome.storage.sync.set({ printerModel: select.value }, () => {
      saved.textContent = PT ? 'Salvo.' : 'Saved.';
    });
  });
  document.getElementById('more').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
})();
