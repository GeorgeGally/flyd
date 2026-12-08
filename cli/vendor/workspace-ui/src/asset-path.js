// Evaluated before Excalidraw (it is the frame's first import): Excalidraw builds its font addresses as its
// own code loads, and with no path set by then every font would be asked of a public CDN instead of Flyd.
window.EXCALIDRAW_ASSET_PATH = `${location.origin}/workspace/assets/`;
