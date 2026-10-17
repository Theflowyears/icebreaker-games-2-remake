/* 促融共竞 · three.js ESM 引导（第 115 轮 / 3D 线）
   -----------------------------------------------------------------------------
   本工程的其它脚本全是**经典脚本**（无构建、无打包、直接 <script src>），而 three r186
   只发 ESM。这里用一个最小的 module 引导把 three 挂到 window.THREE 上：
     · 不打包、不改 three 源码（js/vendor/three.module.js + three.core.js 原样复制，
       来源：_参考项目/Stronghold-Protocol/node_modules/three@0.186.1，只读副本）；
     · 经典脚本按加载顺序先跑，three 稍后才到 → 所有 3D 代码都必须**懒取**
       window.THREE（见 js/battle/scene3d.js 的 three()），绝不假设同步可用。
   失败时 window.__THREE_ERR 记原因，scene3d 据此优雅退回 2D（不白屏）。 */
import * as THREE from './three.module.js';
try {
  window.THREE = THREE;
  window.__THREE_VER = THREE.REVISION;
  window.dispatchEvent(new Event('three-ready'));
} catch (e) {
  window.__THREE_ERR = String((e && e.stack) || e);
}
