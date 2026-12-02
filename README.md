# 听阶 · 六级听力

> **vibe coding 声明**　听阶是我备考六级时和 AI 一起做的。我提需求，自己做题试听，再把哪里用着别扭告诉它。代码、排错和教程主要由 AI（Codex）完成。

一个可以离线使用的 Windows 英语听力练习软件。先听录音作答，提交后在题下点播依据句，或把自己听漏的几秒存成片段。下次打开「学习记录」，同一道题的笔记和原声还能一起找回来。

![听阶的离线练习界面](docs/preview.png)

仓库内置原创示例《校园修理工坊》，约 68 秒，含两道听力题。先听录音作答，提交后可展开完整听力稿。[下载示例录音](app/media/900.mp3) · [查看两道题的选项](app/data/900.json) · [示例素材来源](DEMO-SOURCE.md)

第一次使用时，可以跟着教程完成两道示例题、保存并重听一段原声，再用自己的录音制作第 901 课。[0.5 入门教程](docs/入门教程.md)

## 在 Windows 上运行

下载 Windows x64 发行包，完整解压后双击「听阶.exe」。原创示例也提供单独的录音与题面包。[Windows x64 下载](https://github.com/huhuowo/tingjie/releases/download/v0.5.0/Tingjie-0.5.0-Windows-x64.zip) · [原创示例包](https://github.com/huhuowo/tingjie/releases/download/v0.5.0/Tingjie-Demo-900.zip)

开发环境使用 Node.js 22.12 或以上版本和 npm。首次安装需要联网下载 Electron。

```powershell
git clone https://github.com/huhuowo/tingjie.git
cd tingjie
npm ci
node node_modules/electron/install.js
npm start
```

运行 `npm test` 检查学习记录的保存和恢复。运行 `npm run package` 生成 Windows x64 桌面版，打开 `release` 下发布目录里的 `听阶.exe`。移动软件时请保留整个发布目录。

## 练习与复盘

- **课程库**按年份、考试月份和试卷选课。展开试卷可以看到每节的题号和练习次数。
- **当前练习**支持前后跳 5 秒、拖动时间轴、调整播放速度和音量。设定 A、B 两点后，可以循环回听一个短句。
- **逐题回听**在提交后开放。课程里标好时间的题可以直接听教材片段；每道题也可以记下自己选的 A/B 区间，听一遍、三遍或持续循环。
- **学习记录**按每次提交保存答案、得分、笔记和个人片段。新一轮作答有自己的片段，旧轮次可在历史中回听。侧栏可以导出或恢复本机备份。

## 加入自己的练习

以 `app/data/900.json`、`app/data/900-review.json` 和 `app/media/900.mp3` 为例，给新课分配一个未使用的三位编号。题目文件放 A–D 四个选项，复盘文件放答案和提示，音频按编号命名。最后在 `app/data/catalog.json` 增加一项，填好分组、标题与原题号，重启后即可选课。已经使用过的课程编号应继续对应原来的题目，学习记录会按这些编号恢复。

历年听力可在题源网站按考期查阅。仓库内的演示音频和题目可以直接随源码运行。

| 考期 | 第一套 | 第二套 |
| --- | --- | --- |
| 2025 年 6 月 | [听力题面与音频](https://www.yingyuzhenti.com/cet-6/papers/139/listening) | [听力题面与音频](https://www.yingyuzhenti.com/cet-6/papers/140/listening) |
| 2025 年 12 月 | [听力题面与音频](https://www.yingyuzhenti.com/cet-6/papers/142/listening) | [听力题面与音频](https://www.yingyuzhenti.com/cet-6/papers/143/listening) |
| 2026 年 6 月 | [听力题面与音频](https://www.yingyuzhenti.com/cet-6/papers/145/listening) | [听力题面与音频](https://www.yingyuzhenti.com/cet-6/papers/146/listening) |

## 设计参考与致谢

感谢 **ljl71** 公开「听见 · 六级听力工作室」的实现。我们参考了它从错题回到依据句的操作，以及在一句录音的终点计数、停止或重新播放的设计。听阶沿用自己的 Electron 播放器和记录格式，针对没有逐句时间轴的课，加上了由学习者自己标 A/B、按题目和作答轮次保存的回听片段。[听见原项目](https://github.com/ljl71/cet6-listening-studio) · [回听依据句的实现](https://github.com/ljl71/cet6-listening-studio/blob/8ad1f2c901f7a84390215e9a1799da945bbb067d/src/App.tsx#L199-L206) · [重复播放与停止](https://github.com/ljl71/cet6-listening-studio/blob/8ad1f2c901f7a84390215e9a1799da945bbb067d/src/useAudio.ts#L187-L222) · [我们在听见 Fork 中的对照记录](https://github.com/huhuowo/cet6-listening-studio/tree/docs/tingjie-reference)

课程库的分层展开与学习计数参考了 Anki，按录音恢复进度参考了 Audiobookshelf。感谢这两个项目的贡献者。[Anki](https://github.com/ankitects/anki/blob/main/qt/aqt/deckbrowser.py) · [Audiobookshelf](https://github.com/advplyr/audiobookshelf#features)

听见还公开了按考期整理的资料来源目录。我们用其中的过级鸭对照了 2026 年 6 月第一套长对话 1，四道题的 16 个选项及答案顺序均与本机课程 029 一致。目录还列有整卷音频；听阶分篇录音从零计时，标注片段时须对准实际使用的录音。[上游资料目录](https://github.com/ljl71/cet6-listening-studio/blob/8ad1f2c901f7a84390215e9a1799da945bbb067d/resources/catalog.json) · [对照的试卷](https://www.guojiya.cn/exam/cet6_2026_06_1/answers)
