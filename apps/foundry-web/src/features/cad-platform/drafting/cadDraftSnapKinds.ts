export const cadDraftDefaultSnapKinds=['vertex','midpoint','intersection','center','quadrant','perpendicular','tangent','edge','grid'] as const;
export const cadDraftSnapKinds=[...cadDraftDefaultSnapKinds,'parallel','normal'] as const;
export type CadDraftSnapKind=typeof cadDraftSnapKinds[number];
export function cadDraftSnapSettingsCopy(locale:string){
 if(locale==='zh-HK')return {normal:'垂直於可見直邊',parallel:'平行於可見直邊',title:'吸附目標',all:'全部啟用',none:'全部關閉',note:'Ctrl 暫時切換吸附；方向約束保持獨立。',vertex:'端點／頂點',midpoint:'中點',intersection:'交點',center:'圓心／中心',quadrant:'象限點',perpendicular:'垂足',tangent:'切點',edge:'約束線與邊交點',grid:'網格'};
 if(locale.startsWith('zh'))return {normal:'垂直于可见直边',parallel:'平行于可见直边',title:'吸附目标',all:'全部启用',none:'全部关闭',note:'Ctrl 临时切换吸附；方向约束保持独立。',vertex:'端点／顶点',midpoint:'中点',intersection:'交点',center:'圆心／中心',quadrant:'象限点',perpendicular:'垂足',tangent:'切点',edge:'约束线与边交点',grid:'网格'};
 return {normal:'Perpendicular to visible straight edges',parallel:'Parallel to visible straight edges',title:'Snap targets',all:'Enable all',none:'Disable all',note:'Ctrl temporarily toggles snapping; direction constraints remain independent.',vertex:'Endpoints / vertices',midpoint:'Midpoints',intersection:'Intersections',center:'Centres',quadrant:'Quadrants',perpendicular:'Perpendicular',tangent:'Tangents',edge:'Constrained edge crossings',grid:'Grid'};
}
