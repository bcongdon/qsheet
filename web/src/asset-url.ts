const { basePath = '', assets = {} } = window.__QSHEET_BOOT__ || {};

/** The URL of a file in dist/. It carries the file's version, so the browser can keep it for good. */
export const assetURL = (name: string) =>
  `${basePath}/assets/${name}${assets[name] ? `?v=${assets[name]}` : ''}`;
