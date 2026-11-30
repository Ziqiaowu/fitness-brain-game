# 健身先健脑

一款手机竖屏的健身经营游戏原型：先把动作练熟，再让习惯接管日常。

**手机试玩：[打开健身先健脑](https://ziqiaowu.github.io/fitness-brain-game/)**

## 当前可以体验

- 像素健身房首页与每日训练、恢复安排。
- 按住与松手的短节奏练习，动作熟悉后可自动做组。
- 动作详情与完成反馈展示人体前后视图，区分主练和辅助肌群。
- 今日肌群按实际完成动作汇总组数；PR 与斜方肌代偿单独记录，次日可回顾上一天。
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

## 动作数据与人体图

首批接入徒手深蹲、坐姿器械推胸、宽握颈前高位下拉三项动作。主练与辅助分类来自 [free-exercise-db](https://github.com/yuhonas/free-exercise-db/tree/f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5)，按 Unlicense 使用。人体 SVG 来自 [MuscleMap](https://github.com/Jsplice/MuscleMap/tree/170cfacda79376dd59ac0cf2f7dfab8ff9f4443a)，按 MIT 使用，© 2026 Jsplice / MuscleMap contributors。完整许可证与图形来源说明位于 `ui-prototype/dist/licenses/`。

数据随网页打包，无需外部 API。中文标签、每动作 3 组 × 8 次、当天去重及统计方式由游戏定义；图形只表达目标区域，不代表真实肌肉激活比例或生长量。同一组涉及多个肌群，各肌群组数不能相加为训练总组数。恢复日不产生力量组数，PR 单独计次。

已有存档会保留进度并升级记录：只转换当天已完成的动作，不根据旧的 PR 成就补造今日记录。保留最近 28 天的肌群记录，成长页可回顾最近一天。
