import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {Button, Callout, Checkbox, Dialog, DialogBody, DialogFooter, FormGroup, Icon, InputGroup} from '@blueprintjs/core';
import {useId, useState} from 'react';
import {CAD_FUSED_COMPONENT_LIMIT} from '#shared/cad-model-preview';
import {cadModelArraySize, type CadModelArrayInput} from '../modeling/cadModelArray';

export function CadModelArrayDialog({locale, selected, current, limit, supportsAssembly, inAssembly, error, onApply, onClose}: {
  locale: string; selected: number; current: number; limit: number; supportsAssembly: boolean; inAssembly: boolean; error: string;
  onApply: (input: CadModelArrayInput) => Promise<boolean>; onClose: () => void;
}) {
  const zh = locale.startsWith('zh');
  const prefix = useId();
  const [counts, setCounts] = useState(['2', '1', '1']);
  const [steps, setSteps] = useState(['3', '3', '3']);
  const [assembly, setAssembly] = useState(inAssembly || supportsAssembly && limit > CAD_FUSED_COMPONENT_LIMIT);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const candidate: CadModelArrayInput = {
    counts: counts.map(Number) as [number,number,number],
    steps: steps.map(value => value.trim() ? Number(value) : NaN) as [number,number,number],
    assembly,
  };
  const size = cadModelArraySize(candidate, selected, current, limit);
  const capacity = assembly ? limit : CAD_FUSED_COMPONENT_LIMIT;
  function update(set: typeof setCounts, axis: number, value: string) {
    setFailed(false);
    set(old => old.map((field, index) => index === axis ? value : field));
  }
  async function apply() {
    if (pending || !size?.allowed) return;
    setPending(true);
    try {
      if (await onApply(candidate)) { onClose(); return; }
      setFailed(true);
    } finally { setPending(false); }
  }
  return <Dialog isOpen title={zh ? '三维阵列' : '3D array'} icon="grid-view" canEscapeKeyClose={!pending} canOutsideClickClose={!pending}
    isCloseButtonShown={!pending} onClose={onClose}>
    <form onSubmit={event => {event.preventDefault(); void apply();}}>
      <DialogBody>
        <p>{zh ? '沿世界坐标轴重复所选构件。数量包含原件。' : 'Repeat the selected objects along the world axes. Counts include the originals.'}</p>
        <div className="cad-model-array-fields">{['X','Y','Z'].map((axis, index) => <div key={axis}>
          <FormGroup label={zh ? `${axis} 数量` : `${axis} count`} labelFor={`${prefix}-count-${axis}`}>
            <InputGroup id={`${prefix}-count-${axis}`} type="number" min={1} max={limit} step={1} value={counts[index]} disabled={pending}
              onChange={event => update(setCounts, index, event.currentTarget.value)} />
          </FormGroup>
          <FormGroup label={zh ? `${axis} 间距 (m)` : `${axis} spacing (m)`} labelFor={`${prefix}-step-${axis}`}>
            <InputGroup id={`${prefix}-step-${axis}`} type="number" step="any" value={steps[index]} disabled={pending}
              onChange={event => update(setSteps, index, event.currentTarget.value)} />
          </FormGroup>
        </div>)}</div>
        {supportsAssembly || inAssembly ? <>
          <Checkbox checked={assembly} disabled={pending || inAssembly} onChange={event => {setFailed(false);setAssembly(event.currentTarget.checked);}}
            label={zh ? '保留为独立实体（装配）' : 'Keep separate solids (assembly)'} />
          {assembly && !inAssembly ? <p>{zh ? '转换整个模型为装配，STEP 保留每个构件。重叠部分按各实体分别计量。' : 'Convert the whole model to an assembly. STEP retains each solid and overlapping solids contribute their individual volumes.'}</p> : null}
        </> : null}
        <output className="cad-model-array-count" aria-live="polite">{size
          ? zh ? `新增 ${size.added} 个构件，共 ${size.total} / ${capacity}` : `Add ${size.added} objects · ${size.total} / ${capacity} total`
          : zh ? '请输入有效的数量和非零间距。' : 'Enter valid counts and non-zero spacing for repeated axes.'}</output>
        {failed ? <Callout role="alert" className="cad-model-error cad-model-array-error" intent="danger" icon={<Icon icon="error" size={14}/>}>
          <span>{error || (zh ? '未能生成阵列。请检查构件位置和间距。' : 'Could not generate the array. Check the object positions and spacing.')}</span>
        </Callout> : null}
      </DialogBody>
      <DialogFooter actions={<><Button text={zh ? '取消' : 'Cancel'} onClick={onClose} disabled={pending} />
        <Button type="submit" intent="primary" icon="grid-view" loading={pending} disabled={!size?.allowed}
          text={zh ? '创建阵列' : 'Create array'} /></>} />
    </form>
  </Dialog>;
}
