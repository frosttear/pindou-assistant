# 豆格 · 拼豆图纸生成器

[打开工具](https://frosttear.github.io/pindou-assistant/)

可直接打开 docs/index.html。图片在本机处理，支持长边 24、32、48、104 颗预设和 1–160 颗自定义宽高、2–32 色上限和带坐标、色号、用量的 PNG 图纸。透明度低于 50% 的位置留空。

可切换未熨烫、轻熨烫、重熨烫、图纸和原图。0–100% 滑块仅模拟外观，不代表实际温度或时长，不影响色号、用量或导出。

默认使用 [HansBug 的 MARD 221 社区色卡](https://github.com/HansBug/pindou-color-data/tree/178dafbc9e77d3de556550dbd058270200129186/mard-221-github)，按 OKLab 距离匹配。超出颜色上限时优先保留主色，再结合用量与色差挑选其余颜色，重新匹配并统计。屏幕颜色与实物可能有差异。原图提色模式的编号只在本张图纸内有效。

色卡许可见 docs/LICENSE-palette.txt，Lucide 图标许可见 docs/LICENSE-icons.txt。

运行测试用 node tests/palette.test.cjs。GitHub Pages 从 main 分支的 /docs 目录发布。
