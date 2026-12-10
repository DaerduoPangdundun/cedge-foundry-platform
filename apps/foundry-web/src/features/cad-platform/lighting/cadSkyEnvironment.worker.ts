import {cadBuildWorldPixels,type CadWorldBuildRequest} from './cadWorldEnvironment';

self.onmessage=async ({data}:MessageEvent<CadWorldBuildRequest>)=>{
  try {
    const pixels=await cadBuildWorldPixels(data);
    const transfer=[...new Set((pixels.views?.planes??[pixels.data]).map(pixels=>pixels.buffer))]
      .filter((buffer):buffer is ArrayBuffer=>buffer instanceof ArrayBuffer);
    self.postMessage(pixels,{transfer});
  } catch {
    self.postMessage(null);
  }
};
