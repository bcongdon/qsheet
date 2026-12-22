const loads = new Map();
export function loadEngine(name, boot = {}) {
  if (window.__QSHEET_ENGINES__?.[name]) return Promise.resolve(window.__QSHEET_ENGINES__[name]);
  if (!loads.has(name))
    loads.set(
      name,
      new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `${boot.basePath || ''}/assets/vendor/${name}.js`;
        if (boot.cspNonce) script.nonce = boot.cspNonce;
        script.onload = () => resolve(window.__QSHEET_ENGINES__[name]);
        script.onerror = () => reject(new Error(`Could not load local ${name} engine`));
        document.head.append(script);
      }),
    );
  return loads.get(name);
}
