# 卷知新 PaperNovo · 五张样卷清洁版对比（二）

[十种输出同位置对比](all.png) · [第一轮结果](../README.md)

**这五张样卷建议继续使用 v78 默认净白。** 如果优先保住题目，先看几何卷第 2 题的五边形和多表格卷第 8 题的细线。DocUnfold 整页输入从 256 提高到长边 768 后，路线图、拼音更清楚，圆规痕迹和手写答案也更明显。继续净白会进一步削弱部分印刷细线。

## 高清对比图

点列名看这一组的局部总览，点表内链接看整张试卷。每张分卷图上半部分按输入照片的像素尺寸对齐，下半部分放大相同区域 2 倍。每组第一列都是 v78。

| 样卷 | [纸面与阴影](light.png) | [二值化与去模糊](detail.png) | [DocUnfold 整页直接输出](raw.png) | [DocUnfold 加 GCDRNet](unfold.png) |
| --- | --- | --- | --- | --- |
| 周长与面积 | [灰色分区](light-geometry.png) | [三角形与方框](detail-geometry.png) | [五边形](raw-geometry.png) | [作图线](unfold-geometry.png) |
| 混合运算 | [纸面灰底](light-arithmetic.png) | [符号与表格](detail-arithmetic.png) | [路线图](raw-arithmetic.png) | [手写算式](unfold-arithmetic.png) |
| 语文与拼音 | [拼音与底纹](light-pinyin.png) | [标题与声调](detail-pinyin.png) | [括号填空](raw-pinyin.png) | [行内手写词](unfold-pinyin.png) |
| 英语单词 | [纸面阴影](light-english.png) | [填空线](detail-english.png) | [铅笔字](raw-english.png) | [批改符号](unfold-english.png) |
| 多表格与竖式 | [表格线](light-tables.png) | [表头、竖式](detail-tables.png) | [双表细线](raw-tables.png) | [双表细线](unfold-tables.png) |

下载整个目录后，用浏览器打开 [compare.html](compare.html)，可以任选两种输出，拖动分隔线比较同一位置。请保持 PNG 文件与页面在同一个目录。

## 四种后处理的取舍

| 模型 | 从样卷能看到的效果 |
| --- | --- |
| DocRes | 混合运算卷的纸面和路线图较清楚，第 4 题手写数字依然可见。几何卷三个灰色矩形之间有灰块，右下角还有阴影。 |
| DocShadow | 几何卷右下角的阴影有所减轻，整页仍偏灰，图形区域与周围纸面有色差。 |
| DocEnTR | 纸面接近纯白，几何卷第 2 题五边形清楚。第 1 题的灰色分区几乎消失，第 5 题射线断开。语文卷部分小字缺笔。 |
| DocDiff 快速 5 步 | 混合运算卷保留了路线图、表格与灰底，文字周围有条纹。去模糊没有解决手写答案残留。 |

## 哪一步影响了线条

多表格卷第 8 题两张表共有 10 条水平边线。按原图位置逐列测量，DocUnfold 长边 768 的整页输出只有 26.9% 的采样点满足对比度阈值，接上 GCDRNet 后降到 3.4%。部分细线在第一步就已变浅。第二步进一步降低了这些位置的对比度。

| 处理流程 | 双表横线达到对比度阈值的比例 | 几何卷底部阴影区平均灰度 |
| --- | ---: | ---: |
| v78 默认 | 100.0% | 255.0 |
| DocRes | 99.9% | 193.7 |
| DocShadow | 96.5% | 148.7 |
| DocEnTR | 94.5% | 255.0 |
| DocDiff 快速 5 步 | 99.8% | 100.0 |
| DocUnfold 整页 256 | 0.0% | 96.8 |
| DocUnfold 整页 768 | 26.9% | 97.2 |
| DocUnfold 分块 + GCDRNet | 0.0% | 255.0 |
| DocUnfold 整页 256 + GCDRNet | 0.6% | 255.0 |
| DocUnfold 整页 768 + GCDRNet | 3.4% | 255.0 |

- 横线指标取双表横坐标区间 [192,439)、[491,757)，纵坐标分别为 220、265、309、354、398 和 213、257、302、347、391。每列取上下 7 像素内的灰度中值，减去上下 2 像素内的最小灰度，差值大于 35 计为达标。线条变粗、模糊或偏移都会影响结果。
- 平均灰度取几何卷第 5 题射线下方左上角 (379,1149)、宽 251、高 50 像素的空白区，255 为纯白。变白也可能伴随题目细节丢失。两个指标都只描述选定区域，无法衡量整卷擦除率或 OCR 准确率。

## 各组使用的输入

五张样卷沿用第一轮本地附件，多表格卷为 947 × 1280，其余为 720 × 1280。所有推理均在本地 CPU 完成。展示时在相同位置遮挡个人信息，未手工修复题目。没有测试电子重排、手机速度和导出效果。

**基准和四种后处理。** 基准沿用第一轮 [v78](https://github.com/frosttear/pindou-assistant/tree/3a4c8bed85b09a5cea235f0e56cbee56fdd1c668/docs) 默认清洁版。下列四种模型使用同一份 v78 关闭纸面净白后的输出，保留分区擦除与图形处理。关闭净白也影响边缘和图形处理，不能将全部差异归于后处理模型。

- [DocRes](https://github.com/ZZZHANG-jx/DocRes/tree/d3e3a18c7c7ad10e4615ca2eb6a10f83128d8560) 使用 [docres.pkl](https://huggingface.co/presencesw/DocRes/blob/main/docres.pkl) 的外观增强模式。整页计算提示图，384 × 384 重叠分块推理并加权拼接。
- [DocShadow](https://github.com/fabio-sim/DocShadow-ONNX-TensorRT/releases/tag/v1.0.0) 使用 SD7K ONNX 权重。原尺寸整页推理，边缘补齐到 32 的倍数后裁回原尺寸。
- [DocEnTR](https://github.com/dali92002/DocEnTR/tree/004159e10f69f2b33f5800eeba4175d6f93cb17a) 使用 [H-DIBCO 2012 Base](https://drive.google.com/file/d/1ZOjnqxeg2620x4qLeqHCCmF3wozPnSDv/view) 权重。输入分块 256 × 256，内部图块 8 × 8，边缘补白，二值化阈值 0.5。
- [DocDiff](https://github.com/Royalvice/DocDiff/tree/f422a3af10657eeabeca90f2e862d88c72725845/checksave) 使用 init.pth 和 denoiser.pth 去模糊。采用 384 × 384 重叠分块，使用 5 步 DDIM 快速采样，取 100 步线性调度中的 99、74、50、25、0。结果仅代表这组快速配置，未测完整 100 步。

**DocUnfold 独立流程。** [DocUnfold](https://github.com/CXH-Research/DocUnfold/releases/tag/Weights) 使用 HW5K_DocUnfold.pth，直接输入照片，未使用 v78 的分区保护。整页分别缩至 256 × 256 和长边 768（432 × 768，多表格卷为 576 × 768），每张每档只推理一次，再以双三次插值恢复到输入尺寸。256 方形输入改变了页面宽高比。两档都保留直接输出和经过 [GCDRNet](https://github.com/sdcb/SimdGcdrNet/tree/main/tests/testdata/models) 的结果。另沿用第一轮 256 × 256 重叠分块加 GCDRNet 的结果作对照。
