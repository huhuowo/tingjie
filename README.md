# 听阶 · 六级听力

一个可以离线使用的 Windows 英语听力练习软件。选一段录音，边听边作答。提交后可以逐题看解析、写下听漏的时间点，用 A/B 循环重听那一句。下次打开会回到上次选择的课和播放位置。

![听阶的离线练习界面](docs/preview.png)

仓库内置原创示例《校园修理工坊》，约 68 秒，含两道听力题。先听录音作答，提交后可展开完整听力稿。[下载示例录音](app/media/900.mp3) · [查看两道题的选项](app/data/900.json) · [示例素材来源](DEMO-SOURCE.md)

第一次使用时，可以跟着教程完成两道示例题、备份笔记，再用自己的录音制作第 901 课。[0.4 入门教程](docs/入门教程.md)

## 在 Windows 上运行

普通用户可以下载发行包，完整解压后双击「听阶.exe」。原创示例也提供单独的录音与题面包。[Windows x64 下载](https://github.com/huhuowo/tingjie/releases/download/v0.4.0/Tingjie-0.4.0-Windows-x64.zip) · [原创示例包](https://github.com/huhuowo/tingjie/releases/download/v0.4.0/Tingjie-Demo-900.zip)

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
- **学习记录**保存每次提交的答案、得分和逐题笔记。侧栏可以导出或恢复本机备份。

## 加入自己的练习

以 `app/data/900.json`、`app/data/900-review.json` 和 `app/media/900.mp3` 为例，给新课分配一个未使用的三位编号。题目文件放 A–D 四个选项，复盘文件放答案和提示，音频按编号命名。最后在 `app/data/catalog.json` 增加一项，填好分组、标题与原题号，重启后即可选课。已经使用过的课程编号应继续对应原来的题目，学习记录会按这些编号恢复。

历年听力可在题源网站按考期查阅。仓库内的演示音频和题目可以直接随源码运行。

| 考期 | 第一套 | 第二套 |
| --- | --- | --- |
| 2025 年 6 月 | [听力题面与音频](https://www.yingyuzhenti.com/cet-6/papers/139/listening) | [听力题面与音频](https://www.yingyuzhenti.com/cet-6/papers/140/listening) |
| 2025 年 12 月 | [听力题面与音频](https://www.yingyuzhenti.com/cet-6/papers/142/listening) | [听力题面与音频](https://www.yingyuzhenti.com/cet-6/papers/143/listening) |
| 2026 年 6 月 | [听力题面与音频](https://www.yingyuzhenti.com/cet-6/papers/145/listening) | [听力题面与音频](https://www.yingyuzhenti.com/cet-6/papers/146/listening) |

课程库的分层展开与学习计数参考了 Anki，按录音恢复进度参考了 Audiobookshelf。[Anki](https://github.com/ankitects/anki/blob/main/qt/aqt/deckbrowser.py) · [Audiobookshelf](https://github.com/advplyr/audiobookshelf#features)
