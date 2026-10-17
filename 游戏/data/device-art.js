/* 由 构建/build_device_art.js 生成，勿手改。 */
window.CR_DEVICE_ART = {
 "v": 1,
 "generatedBy": "构建/build_device_art.js",
 "note": "装置 / 装饰的官方材质贴图精灵表。page = 图集 PNG；sprites[key] = { x,y,w,h（图集像素）, ax/ay（锚点比例）, wT/hT（格单位尺寸）}；keys = 官方装置 key → 语义角色；roles = 角色 → 精灵 key；deco = 地块装饰类型 → 精灵 key。材质全部裁自 素材工程/tile_out/res 的官方 Albedo 贴图（wood/stone/moss/steel/hazard/crystal/mud/concrete）。不要手改本文件，改 构建/build_device_art.js 再重新生成。",
 "page": "assets/maps/dev/device-atlas.png",
 "cell": 256,
 "base": 246,
 "materials": [
  {
   "name": "wood",
   "src": "res/TX_MUSHROOM.png",
   "rect": [
    624,
    560,
    64,
    64
   ]
  },
  {
   "name": "stone",
   "src": "tile-atlas/TX_Multi_player_A.png",
   "rect": [
    0,
    1280,
    256,
    256
   ]
  },
  {
   "name": "moss",
   "src": "res/TX_MUSHROOM.png",
   "rect": [
    384,
    608,
    64,
    64
   ]
  },
  {
   "name": "steel",
   "src": "res/TX_zhong.png",
   "rect": [
    576,
    832,
    128,
    128
   ]
  },
  {
   "name": "hazard",
   "src": "res/TX_037_airsup.png",
   "rect": [
    320,
    320,
    128,
    128
   ]
  },
  {
   "name": "crystal",
   "src": "res/TX_fire_crystal.png",
   "rect": [
    624,
    800,
    64,
    64
   ]
  },
  {
   "name": "mud",
   "src": "tex/TX_Doss_shore_sandground_B.png",
   "rect": [
    384,
    640,
    256,
    256
   ]
  },
  {
   "name": "concrete",
   "src": "tile-atlas/TX_Multi_player_A.png",
   "rect": [
    256,
    512,
    256,
    256
   ]
  }
 ],
 "sprites": {
  "crate_wood": {
   "x": 0,
   "y": 0,
   "w": 256,
   "h": 256,
   "ax": 0.5,
   "ay": 0.9609,
   "wT": 0.66,
   "hT": 0.62
  },
  "barrier": {
   "x": 256,
   "y": 0,
   "w": 256,
   "h": 256,
   "ax": 0.5,
   "ay": 0.9609,
   "wT": 0.78,
   "hT": 0.44
  },
  "platform": {
   "x": 512,
   "y": 0,
   "w": 256,
   "h": 256,
   "ax": 0.5,
   "ay": 0.9609,
   "wT": 0.92,
   "hT": 0.36
  },
  "machine": {
   "x": 768,
   "y": 0,
   "w": 256,
   "h": 256,
   "ax": 0.5,
   "ay": 0.9609,
   "wT": 0.8,
   "hT": 0.86
  },
  "rubble": {
   "x": 0,
   "y": 256,
   "w": 256,
   "h": 256,
   "ax": 0.5,
   "ay": 0.9609,
   "wT": 0.72,
   "hT": 0.38
  },
  "mound": {
   "x": 256,
   "y": 256,
   "w": 256,
   "h": 256,
   "ax": 0.5,
   "ay": 0.9609,
   "wT": 0.7,
   "hT": 0.32
  },
  "bush": {
   "x": 512,
   "y": 256,
   "w": 256,
   "h": 256,
   "ax": 0.5,
   "ay": 0.9609,
   "wT": 0.72,
   "hT": 0.52
  },
  "mushroom": {
   "x": 768,
   "y": 256,
   "w": 256,
   "h": 256,
   "ax": 0.5,
   "ay": 0.9609,
   "wT": 0.66,
   "hT": 0.66
  },
  "crystal": {
   "x": 0,
   "y": 512,
   "w": 256,
   "h": 256,
   "ax": 0.5,
   "ay": 0.9609,
   "wT": 0.52,
   "hT": 0.8
  },
  "turret": {
   "x": 256,
   "y": 512,
   "w": 256,
   "h": 256,
   "ax": 0.5,
   "ay": 0.9609,
   "wT": 0.8,
   "hT": 0.62
  },
  "block": {
   "x": 512,
   "y": 512,
   "w": 256,
   "h": 256,
   "ax": 0.5,
   "ay": 0.9609,
   "wT": 0.46,
   "hT": 0.3
  },
  "stone": {
   "x": 768,
   "y": 512,
   "w": 256,
   "h": 256,
   "ax": 0.5,
   "ay": 0.9609,
   "wT": 0.34,
   "hT": 0.2
  },
  "grass": {
   "x": 0,
   "y": 768,
   "w": 256,
   "h": 256,
   "ax": 0.5,
   "ay": 0.9609,
   "wT": 0.36,
   "hT": 0.34
  }
 },
 "roles": {
  "crate": "crate_wood",
  "barrier": "barrier",
  "platform": "platform",
  "machine": "machine",
  "rubble": "rubble",
  "mound": "mound",
  "bush": "bush",
  "mushroom": "mushroom",
  "crystal": "crystal",
  "turret": "turret",
  "block": "block"
 },
 "keys": {
  "trap_001_crate": "crate",
  "trap_020_roadblock": "crate",
  "trap_172_trbox": "crate",
  "trap_178_trrbox": "crate",
  "trap_248_crprop": "crate",
  "trap_097_hstone": "barrier",
  "trap_208_mufrst": "barrier",
  "trap_154_mugtps": "barrier",
  "trap_219_fttreant": "barrier",
  "trap_207_mufrwl": "platform",
  "trap_040_canoe": "platform",
  "trap_260_murbas": "platform",
  "trap_205_mufrfm": "machine",
  "trap_206_mufrbk": "machine",
  "trap_209_mufrbs": "machine",
  "trap_166_muwork": "machine",
  "trap_179_muctrl": "machine",
  "trap_259_murjet": "machine",
  "trap_121_gractrl": "machine",
  "trap_098_mire": "machine",
  "trap_139_dhtl": "machine",
  "trap_137_winfire": "machine",
  "trap_096_gflag": "machine",
  "trap_042_tidectrl": "machine",
  "trap_112_crsbow": "machine",
  "trap_048_neonlamp": "machine",
  "trap_203_mufrprn": "rubble",
  "trap_032_mound": "mound",
  "trap_015_tree": "mushroom",
  "trap_086_larva": "bush",
  "trap_011_ore": "crystal",
  "trap_010_frosts": "crystal",
  "trap_196_cnnon": "turret",
  "trap_147_spblls": "turret",
  "trap_007_ballis": "turret"
 },
 "deco": {
  "crate": "crate_wood",
  "stone": "stone",
  "bush": "bush",
  "grass": "grass",
  "rubble": "rubble",
  "mound": "mound"
 }
};
