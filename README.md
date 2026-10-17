# 促融共竞 #2 · 复刻 / Rhodes Island Icebreaker Games #2 — local web remake

> ### ⚠️ 0.1.0 测试版 / v0.1.0 test build
>
> **功能实现还没有完善。** 这是第一版可运行的测试版本：界面、战斗引擎、技能释放与流程都跑得起来，
> 但仍有未完成的模块与已知缺陷，随时可能有破坏性改动，不适合当作稳定版使用。
> **This is a 0.1.0 test build — not feature-complete.** The interface, battle engine, skill release
> and flow run, but modules are still missing and defects are known; expect breaking changes.

明日方舟限时活动 **「促融共竞」#2（RHODES ISLAND ICEBREAKER GAMES #2）** 的本地网页复刻：
界面、战斗引擎、技能释放、流程全部重写；素材与坐标以**官方原资源**为准。

本仓库包含**客户端（`游戏/`）与构建管线（`构建/`）**。素材工程、解包产物、备份与参考项目等本地
工程目录**不在**仓库里。

> A local, browser-based remake of Arknights' limited event *Rhodes Island Icebreaker Games #2*:
> the interface, the battle engine, skill release and the whole flow were rewritten; assets and
> map coordinates follow the official ones. This repository carries the client (`游戏/`) and the
> build pipeline (`构建/`) only — the unpacking workspace, backups and reference projects stay
> local.

---

## 怎么跑起来 / How to run

1. 装 [Node.js](https://nodejs.org)（LTS，运行时零第三方依赖）
2. **先补齐素材**（见下一节），否则地图与干员贴图会缺
3. 双击 `游戏/启动.bat`（或在该目录执行 `node server.js`）
4. 浏览器打开控制台打印的地址，默认 <http://127.0.0.1:8787>（被占用会自动顺延）
5. 建议窗口 1920×1080；界面按 1920×1080 设计并自动等比缩放

玩法、操作、调试参数、素材与数据来源的细节见 **[`游戏/README.md`](游戏/README.md)**。

### 局域网联机 / LAN multiplayer

1. 两台机器都能打开 `http://<房主IP>:端口`
2. 主界面「组队参加」→ 房间页右上角「⇄ 局域网联机」
3. 一方「创建房间」得到 6 位赛手 ID，另一方输入 ID「加入房间」
4. 双方选图 → 进入备战（干员协调选人互通、双方 ready 才开赛）→ 开打
5. 战斗中部署 / 撤退 / 技能 / 请求费用 / 倍速 / 暂停 / 标记 / 跳过休整都会镜像到对端；
   顶部延迟显示真实 RTT/2

---

## 素材在 Release 里 / The assets live in Releases

`游戏/assets/` 是 **1.95 GB、14,866 个文件**（PNG 贴图、Spine 骨骼、atlas、音频）。它没有进仓库
树，因为本机到 `github.com:443` 的连接被重置、只能走 REST API，而逐个上传这些二进制会消耗
14,866 次请求、撞上每小时 5,000 次的限额。

它被打成**两个分卷 zip** 挂在 [Releases](../../releases) 上（`v0.1.0`，标记为预发布）：

| 分卷 | 内容 |
|---|---|
| `game-assets-1.zip` | `audio/` `chibi/` `chibi_battle/` `enemies/` `example/` `fx/` + 根目录零散贴图 |
| `game-assets-2.zip` | `maps/` `modules/` `ops/` `skills/` `ui/` |

**用法：把两个 zip 都解压到本仓库根目录**，它们各自带着 `游戏/assets/…` 的路径，会合并进正确位置：

```
<仓库根>/游戏/assets/chibi/…
<仓库根>/游戏/assets/ops/…
```

解压后 `游戏/assets/` 应包含 11 个子目录 + 12 个零散贴图。

> The 1.95 GB asset set ships as two split Release archives because this machine cannot reach
> `github.com` over git and the REST API budget (5,000 requests/hour) does not cover 14,866 binary
> uploads. Extract **both** zips at the repository root; they carry their `游戏/assets/…` paths.

---

## 仓库结构 / Layout

```
构建/                    构建管线：从解包数据生成游戏数据与贴图
  build_*.js             各模块的构建脚本（关卡、技能、干员、敌人、贴图…）
  fetch_*.js             从 PRTS / 官方接口抓取数据
  gd/ gd-extra/ ops/ raw/ stages/ official/   提取出的游戏数据与中间产物
  _archive/ _parts/ _staged/ _data/ ref/      构建中间态
游戏/                    交付物：可直接跑起来的客户端
  index.html             1920×1080 舞台 + 屏幕路由
  server.js              零依赖 Node HTTP + WebSocket 服务端（含房间表）
  js/  core(组件/精灵) wiki stage(舞台+路由) store(存档) sfx net(联机) lansnap(截图) mode(模式)
  css/  base kit screens battle endfield
  data/ gd-skills.js 等  构建产出的游戏数据
  assets/                ★ 不在仓库里，见上一节
  README.md              40 KB 的完整说明（玩法/操作/调试/素材来源）
```

`游戏/_dev/` 与 `游戏/_legacy-v1/` 是同一客户端在本机的工作副本与旧版，属于本地工程，**没有上传**。

---

## 版权与使用 / Rights

- **代码**：本仓库由 **Theflowyears** 编写（构建管线与客户端重写部分）。
- **游戏美术、音频、Spine 骨骼、地图坐标、干员与关卡数据**：版权归 **鹰角网络
  （Hypergryph / Studio Montagne）** 及相应画师所有，取自官方客户端资源，**不在任何开源许可范围内**。
- 因此本仓库**不附 LICENSE**：代码可供你阅读、学习与本地运行；素材**仅供个人在本地游玩**——
  请勿商用、请勿二次分发、请勿用于任何公开传播的衍生作品。
- 若你是权利人并希望移除其中任何内容，请开 issue，我会立刻删掉。

> The code here is by Theflowyears. The game art, audio, Spine skeletons, map coordinates and
> operator/stage data belong to Hypergryph / Studio Montagne and their artists, and are **not**
> covered by any open-source licence. Hence no LICENSE file: read, learn from and run the code
> locally; the assets are for **personal, local play only** — no commercial use, no redistribution.
