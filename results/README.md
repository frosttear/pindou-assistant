# 卷知新 · 五张样卷的清洁版对比

[第二轮对比 · DocRes、DocShadow、DocEnTR、DocDiff 和 DocUnfold 整页推理](round-2/)

[打开高清总览](overview.png) · 每张分卷图上方按原像素并排展示，下方有三处同位置的 2 倍放大。手机查看时，可打开图片后放大。

| 左 A | 中 B | 右 C |
| --- | --- | --- |
| v78 默认清洁版，开启纸面净白 | v78 关闭纸面净白，保留分区擦除和图形处理，再运行 GCDRNet | 原图经 DocUnfold 修复，再运行 GCDRNet |

[![五张样卷的同位置局部对照](overview.png)](overview.png)

## 高清整页与局部

| 样卷 | 图像尺寸 | 建议查看 |
| --- | --- | --- |
| [周长与面积](geometry.png) | 2288 × 2863 | A、B 都保留了第 2 题五边形。B 在第 1 题出现灰块，第 5 题射线下留有阴影。C 丢失了多条斜边。 |
| [混合运算](arithmetic.png) | 2288 × 2695 | A、B 保留了路线图和表格，表格内仍有手写数字。C 留下了部分手写算式，题干也有缺笔。 |
| [语文与拼音](pinyin.png) | 2288 × 2663 | A、B 的拼音和括号较完整，但第 2 题的对勾和部分行内答案仍在。C 的标题、拼音和声调损失明显。 |
| [英语单词](english.png) | 2288 × 2761 | A、B 保留了大部分填空线，Unit 2 有残迹和缺笔。C 留下了成片铅笔字。 |
| [多表格与竖式](tables.png) | 2972 × 2909 | A 的细表格线较完整。B 部分线条变淡，第 11 题有红框残留。C 的表格和竖式几乎消失。 |

**这批样卷建议保留 A 作为默认方案。** 这里比较的是三套处理流程的清洁版输出。B 与 A 的图形恢复、边缘处理也受净白开关影响。C 直接从照片生成，没有使用 v78 的分区保护。这些结果不能单独衡量一个模型的准确率。

## 测试说明

- 输入为先前五张样卷的本地附件。多表格卷为 947 × 1280，其余四张均为 720 × 1280。没有超分辨率重建。灰色遮挡覆盖个人信息和相关边角，三列位置一致。未手工修改题目或清理残留。
- A、B 使用 [v78 源码](https://github.com/frosttear/pindou-assistant/tree/3a4c8bed85b09a5cea235f0e56cbee56fdd1c668/docs) 在 Chromium 中渲染，同一张卷共用识别分区和手写掩膜。
- C 使用 [DocUnfold](https://github.com/CXH-Research/DocUnfold/tree/274424d026b18b340ce1c29c425fabb62a2a5dd2) 的 [HW5K_DocUnfold.pth](https://github.com/CXH-Research/DocUnfold/releases/tag/Weights)，PyTorch CPU 推理。为保留原图分辨率，按 256 × 256 像素重叠分块，固定随机种子 3407，取第七阶段输出并加权拼接。分块上下文可能影响结果。
- B、C 使用同一套 [GCDRNet](https://github.com/ZZZHANG-jx/GCDRNet) 的 [GC-Net 和 DR-Net ONNX 权重](https://github.com/sdcb/SimdGcdrNet/tree/main/tests/testdata/models)。先复制边缘补齐至 32 的倍数，再整页推理并裁去补边。
- 核查 C 的中间结果时，在多表格卷第 8 题双表区域（原图左上角坐标 183、209，宽 584、高 195）统计灰度低于 200 的像素。原图为 12,283 个，DocUnfold 后为 147 个，GCDRNet 后为 65 个。大部分细节在第一步已丢失。该数值仅反映该区域暗像素变化。
- 测试范围限于清洁版图片。未评测电子重排、OCR 准确率、微信端性能或 PDF 导出。
