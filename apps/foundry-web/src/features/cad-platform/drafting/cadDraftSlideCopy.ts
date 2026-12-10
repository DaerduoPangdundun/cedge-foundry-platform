export function cadDraftSlideCopy(locale:string,edgeMode=false){const zh=locale.startsWith('zh');return {
 title:edgeMode?(zh?'滑移边':'Slide edges'):zh?'滑移顶点':'Slide vertices',previous:zh?'上一条边':'Previous edge',next:zh?'下一条边':'Next edge',even:zh?'等距':'Even distance',clamp:zh?'限制在边内':'Clamp to edge',flip:edgeMode?(zh?'从另一端量距':'Measure from opposite end'):zh?'切换相邻边':'Switch adjacent edge',
 hint:edgeMode?(zh?'整条边的端点沿相邻边滑移。比例 0.5 表示各走半条边；等距模式按世界距离移动，可输入 mm。E 切换等距，等距时 F 切换量距端，C 切换限制。':'Edge endpoints slide along neighbouring edges. A factor of 0.5 travels half of each rail; Even uses world distances and accepts mm. E toggles Even, F changes the measuring end in Even mode, C toggles Clamp.'):
 zh?'沿相邻边滑移。比例输入 0.5 表示半条边；等距模式可输入 mm。E 切换等距，F 切换边，C 切换限制。':'Slide along adjacent edges. A factor of 0.5 travels half an edge; Even accepts mm. E toggles Even, F switches edges, C toggles Clamp.',
 rails:zh?'沿相邻边':'Along neighbours',
 factor:zh?'输入无单位滑移比例，如 0.5。':'Enter a dimensionless slide factor, such as 0.5.',
};}
export function cadDraftSlideLabel(locale:string,slide:{side:'previous'|'next';amount:number;even:boolean;edgeMode?:boolean;flipped?:boolean},raw:string){
 const copy=cadDraftSlideCopy(locale,slide.edgeMode),value=raw.trim()||`${Number(slide.amount.toPrecision(6))} ${slide.even?'m':'×'}`;
 return `${copy.title} · ${slide.edgeMode?(slide.even?(slide.flipped?copy.flip:copy.even):copy.rails):copy[slide.side]} · ${value} · E / F / C · Enter / Esc`;
}
