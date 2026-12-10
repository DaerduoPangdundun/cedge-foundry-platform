import type {CadPlacedLabel} from './cadDraftLabelLayout';
/** View-only callout. It never becomes a model edge or an exported quantity. */
export function CadDraftLabelLeader({label}:{label?:CadPlacedLabel}){
 const leader=label?.leader;if(!leader||label.hidden)return null;
 return <g data-label-leader stroke="#697c8c" strokeWidth=".85" fill="none"><line x1={leader.from[0]} y1={leader.from[1]} x2={leader.to[0]} y2={leader.to[1]}/><circle cx={leader.from[0]} cy={leader.from[1]} r="2" fill="#697c8c" stroke="none"/></g>;
}
