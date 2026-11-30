# 健身先健脑

一款手机竖屏的健身经营游戏原型：先把动作练熟，再让习惯接管日常。

**手机试玩：[打开健身先健脑](https://ziqiaowu.github.io/fitness-brain-game/)**

## 当前可以体验

- 像素健身房首页与每日训练、恢复安排。
- 按住与松手的短节奏练习，动作熟悉后可自动做组。
- 每周训练计划编辑、分享码复制与导入。
- 三餐选择、补剂营养标签、购买与背包食用。
- 习惯成长、身体参数面板、可选 PR 与阶段报告版式。
- 右上角菜单切换第 1、2、3 周示例进度；第 3 周演示托管遇到事件暂停。

这是 UI 交互原型，尚未接入真实 3D 训练动画、身体成长结算或完整随机剧情。AI 生成的像素风概念图用于场景与角色。参数用于游戏界面验证，不作为现实训练指导。

## 和朋友试玩

项目已通过 GitHub Pages 发布，把这个链接发给朋友即可：

**https://ziqiaowu.github.io/fitness-brain-game/**

手机浏览器直接打开，不需要安装游戏或登录 GitHub。仓库地址用于看代码，Pages 地址用于玩游戏。

每位玩家的进度保存在自己的浏览器，互不影响；没有联机或跨设备云存档。

## 本地运行

需要 Python 3；不需要安装前端依赖。

```powershell
py -m http.server 5173 --directory ui-prototype/dist
```

打开 `http://localhost:5173/`。也可运行 `py tools/build_ui_html.py` 导出独立 HTML 文件。

## 目录

```text
ui-prototype/dist/        网页、脚本、样式和运行所需 AI 素材
ui-prototype/tools/       浏览器交互验证脚本
tools/build_ui_html.py    独立 HTML 导出工具
.github/workflows/        GitHub Pages 自动发布
```

工作区里的原始策划文档、美术草稿、检查截图、Sites 配置与本地 Git 备份不包含在首批 GitHub 上传文件中。

## 发布更新

修改 `ui-prototype/dist/` 后提交并推送到 `main`，GitHub Actions 会自动更新 Pages。首次需要在 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。

当前使用静态 HTML/CSS/JavaScript，素材路径均为相对路径，可以部署在 GitHub Pages 的仓库子路径中。
