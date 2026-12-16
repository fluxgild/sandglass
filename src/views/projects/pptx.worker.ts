import { getSlides, loadPresentation } from '@office-kit/pptx';
import { renderSlideToSvg } from '@office-kit/pptx-preview';

const MB = 1024 * 1024;
let deck: Promise<Awaited<ReturnType<typeof loadPresentation>> | null>;

// 一个预览窗口只解析一次。按放映顺序绘制当前页，关闭窗口即终止线程。
self.onmessage = async ({ data }: MessageEvent<ArrayBuffer | number>) => {
  if (data instanceof ArrayBuffer) {
    deck = loadPresentation(data, { limits: {
      maxEntries: 4096, maxTotalUncompressedBytes: 64 * MB, maxXmlPartBytes: 8 * MB, maxTotalXmlBytes: 24 * MB,
    } }).catch(() => null);
    return;
  }
  try {
    const presentation = await deck;
    if (!presentation) return self.postMessage({ page: data });
    const slides = getSlides(presentation);
    const svg = renderSlideToSvg(presentation, slides[data], { textLayout: 'svg' });
    // 仅作静态图片，不将文件提供的 SVG 标记挂到应用 DOM。
    self.postMessage({ page: data, count: slides.length, image: new Blob([svg], { type: 'image/svg+xml' }) });
  } catch {
    self.postMessage({ page: data });
  }
};
