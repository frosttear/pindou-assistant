# 豆格 · 拼豆图纸生成器

[打开工具](https://frosttear.github.io/pindou-assistant/)

可直接打开 docs/index.html。图片在本机处理，支持长边 24、32、48 颗及 104 × 104 固定方板预设和 1–160 颗自定义宽高、2–64 色上限和带坐标、色号、用量的 PNG 图纸。透明度低于 50% 的位置留空。

默认开启智能尺寸。比较不同网格缩小后的图像误差、边缘细节与预计用豆量，自动选择最长边不超过 104 的尺寸。长边不超过 32 像素的图保持原尺寸。手动选择会关闭智能尺寸。

104 方板会等比居中放置图片，边缘留空。颜色上限默认按宽高乘积的平方根除以 2 后减 4，四舍五入并限制在 2–64 色。手动调色后保留所选上限，点击「随尺寸调整」恢复自动。

可切换未熨烫、轻熨烫、重熨烫、图纸和原图。0–100% 滑块仅模拟外观，不代表实际温度或时长，不影响色号、用量或导出。

默认使用 [HansBug 的 MARD 221 社区色卡](https://github.com/HansBug/pindou-color-data/tree/178dafbc9e77d3de556550dbd058270200129186/mard-221-github)，按 OKLab 距离匹配。超出颜色上限时优先保留主色，再结合用量与色差挑选其余颜色，重新匹配并统计。屏幕颜色与实物可能有差异。原图提色模式的编号只在本张图纸内有效。

色卡许可见 docs/LICENSE-palette.txt，Lucide 图标许可见 docs/LICENSE-icons.txt。

运行测试用 node tests/palette.test.cjs。GitHub Pages 从 main 分支的 /docs 目录发布。

安装 Playwright 及 Chromium 后，在仓库根目录运行 node tests/sizes.cjs 可验证尺寸和自动配色。可通过 CHROME_BIN 指定浏览器路径。
