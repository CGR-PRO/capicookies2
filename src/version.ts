declare const __APP_VERSION__: string;
declare const __APP_BUILD_DATE__: string;

/** Versão instalada (de package.json, gravada na compilação). */
export const APP_VERSION: string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0-dev';
export const APP_BUILD_DATE: string = typeof __APP_BUILD_DATE__ !== 'undefined' ? __APP_BUILD_DATE__ : '';
