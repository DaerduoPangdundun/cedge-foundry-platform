import {cadLoadMaterialKernel} from './cadMaterialKernel';
import {cadMaterialPixels, type CadMaterialPixels} from './cadMaterialImages';
import {cadMaterialChannels, type CadMaterialChannel} from './cadMaterialLibrary';
import type {CadMaterialPreviewReply, CadMaterialPreviewRequest} from './cadMaterialPreviewProtocol';

const worker = self as unknown as {
  onmessage: ((event: MessageEvent<CadMaterialPreviewRequest>) => void) | null;
  postMessage: (reply: CadMaterialPreviewReply, transfers?: Transferable[]) => void;
};
let images: Partial<Record<CadMaterialChannel, CadMaterialPixels>> = {};
let graphImages: readonly (CadMaterialPixels | undefined)[] = [];

worker.onmessage = async ({data}) => {
  try {
    const kernel = await cadLoadMaterialKernel();
    if (data.images) {
      const sources = data.images;
      const channels = await Promise.all(cadMaterialChannels.flatMap(channel => {
        const image = sources[channel];
        return image ? [cadMaterialPixels(image, true).then(pixels => [channel, pixels] as const)] : [];
      }));
      images = Object.fromEntries(channels);
    }
    if(data.graphImages)graphImages=await Promise.all(data.graphImages.map(image=>image&&cadMaterialPixels(image,true)));
    const rgba = kernel.preview(data.surface, images, data.size, data.yaw, data.pitch,data.graph,graphImages);
    worker.postMessage({rgba, size: data.size}, [rgba.buffer]);
  } catch {
    worker.postMessage({error: true});
  }
};
