/* 3D 线探针：官方主题网格（data/map-mesh.js）接线状态 */
(function () {
  var g = window.__game, R = g && g.R, b = g && g.b;
  if (!R || !b || !window.BScene3D) return 'no scene';
  var st = window.BScene3D.status();
  return JSON.stringify({
    level: (b.L || {}).id, meshOn: st.meshOn, meshLoad: st.meshLoad, meshErr: st.meshErr,
    meshInfo: st.meshInfo, official: st.official, meshes: st.meshes,
    themeFromTable: (window.CR_LEVEL_THEME || {})[(b.L || {}).id] || null,
    hasTable: !!window.CR_LEVEL_THEME, hasMesh: !!window.CR_MAP_MESH,
    tiles: st.tiles, cliffs: st.cliffs, state: st.state, err: st.err, miss: st.miss,
    errs: (window.__errs || []).slice(-3)
  });
})()
