# 目录提交文案：NextBigTool + ToolScout（2026-11-29）

这两家的收录页都在 Google 美国 "roblox gui maker" 前十里（nextbigtool 第 4、toolscout 第 7），收录的都是 robloxguimaker.dev。目标是把我们也挂上去。

| | NextBigTool | ToolScout |
|---|---|---|
| 提交入口 | https://www.nextbigtool.com/ → 右上 "Submit Your Tool"（先用邮箱登录） | https://toolscout.ai/submit（先登录） |
| 费用 | 免费档：终身收录 1 个产品 | 免费；付费 Boost/Featured 只是加快审核 |
| 审核 | 未写明 | 人工审核，免费档"一周或更久" |
| 外链 | `rel="noopener noreferrer"`：传权重；但来访在 PVUV 里会显示成直接访问 | `rel="noopener sponsored"`：不传权重，价值在收录页本身排进前十 + 引荐流量 |
| 对方条目 | 名称 "Roblox GUI Maker"，分类 Gaming & Game Dev，价格 Free | 名称 "Roblox GUI Maker"，分类 Development Tools › App & Website Builders，价格 Free |

**名称撞车**：两家都已有一个叫 "Roblox GUI Maker" 的条目（网址后缀都是 `roblox-gui-maker`），属于对方。我们直接用同名，可能被当成重复提交拒掉，或者生成 `roblox-gui-maker-2` 这种网址。所以名称里带上域名，并在给审核员的备注里说明。

---

## 通用字段（两家都用）

**Name**（首选）

```
Roblox GUI Maker (robloxguimaker.app)
```

被要求去掉括号时的备选：`RobloxGUIMaker.app`

**Website URL**

```
https://robloxguimaker.app/
```

**Tagline / 一句话介绍**（65 字符）

```
Free AI Roblox GUI maker: edit real ScreenGuis, export clean Luau
```

**Short description**（150 字符；ToolScout 的 meta 描述超过约 153 字符会被截断加省略号）

```
Free Roblox GUI maker: describe a menu, shop or HUD, edit a real ScreenGui in your browser and export clean Luau for Roblox Studio. No login, no card.
```

**Long description / About**（约 150 词）

```
Roblox GUI Maker (robloxguimaker.app) is a free, browser-based builder for Roblox game interfaces. Describe a screen in plain English (a simulator shop, an RPG inventory, a daily rewards popup) and the AI builds an editable ScreenGui made of real Roblox instances: Frame, TextButton, UIListLayout, UICorner, UIGradient. Or start from one of 13 templates and drag, resize and tweak properties on a canvas with desktop, tablet and phone previews.

When it looks right, export a clean Luau LocalScript plus optional server handlers for RemoteEvents, or download the whole project as a ZIP. Native .rbxmx files for Studio and six themed 5-screen game UI kits are a one-time Pro purchase ($9.90 or $19.90), with no subscription.

No account and no credit card: the editor, Luau export and 5 AI generations a day are free. Extra tools include a Gamepass icon maker, a UDim2 UI sizer and an offline Studio sync plugin.
```

**Pricing**：Freemium（核心功能免费；Pro 一次性 $9.90 / $19.90，不是订阅）

**Tags**（能填几个填几个）

```
roblox, roblox studio, gui maker, game ui, luau, ai ui generator, game development, no-code
```

**Note to reviewer**（表单里有给审核员的备注栏就填；没有就不填，不要写进公开的描述里）

```
Note: there is an existing listing called "Roblox GUI Maker" for robloxguimaker.dev. This is a different, unrelated product at robloxguimaker.app, so please don't merge the two.
```

**图片**（都在 `docs/directory-assets/`）

| 文件 | 用途 |
|---|---|
| `00-logo-512.png` | Logo（512×512） |
| `01-home.png` | 截图 1：首页首屏，AI 输入框（1280×800） |
| `02-editor-daily-rewards.png` | 截图 2：编辑器 + Luau 导出（1280×800），ToolScout 只要一张就用这张 |
| `03-templates.png` | 截图 3：模板库（1280×800） |

---

## NextBigTool 专用

- **Category**：Gaming & Game Dev（和对方同类，用户在这个分类里能同时看到两家）
- **Pricing**：Freemium；没有这个选项就选 Free
- **Product Video**：先空着。YouTube 视频拍好后（脚本在 `docs/youtube-60s-script.md`）回来补，对方这一栏也是空的。
- **首条评论**（上线后用自己的账号发，可选）：

```
Hi! I built this because making a Roblox GUI in Studio means clicking through the Properties panel for every Frame and button. Here you describe the screen or drag it together, preview it on phone and desktop, and copy the Luau. It's free with no login. Feedback on what screens you'd want next is very welcome.
```

## ToolScout 专用

- **Category**：Development Tools › App & Website Builders（和对方同一类）。能多选的话加上 Coding Assistants。
- **Pricing**：Free + Paid（一次性付费）
- **Platforms**：Website
- 免费档审核要一周或更久，上线后会发邮件通知。

---

## 提交后

- [ ] 两家上线后记下条目网址，补进这份文件
- [ ] 4~6 周后查一次 "roblox gui maker" 的前十，看两个收录页有没有带上我们
- [ ] 再按 `backlink-directories-top50.csv` 往下提交（saashub 81、peerpush 79、sideprojectors 72……），能复用上面的文案
