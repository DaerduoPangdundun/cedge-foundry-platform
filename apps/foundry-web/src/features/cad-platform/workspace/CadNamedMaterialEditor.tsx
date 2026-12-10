import "../../../styles/vendor/blueprint-deferred-forms.scss";
import "../../../styles/vendor/blueprint-slider.scss";
import {Button, Callout, FormGroup, HTMLSelect, Icon, InputGroup, Slider} from '@blueprintjs/core';
import {lazy,Suspense,useEffect,useId,useMemo,useRef,useState} from 'react';
import {CadMaterialPreview} from '../materials/CadMaterialPreview';
import {cadImportMaterialImage} from '../materials/cadMaterialImages';
import {CAD_MATERIAL_IMAGE_ACCEPT} from '../materials/cadMaterialImageFormat';
import {
  CAD_MATERIAL_LIBRARY_LIMIT, cadDefaultMaterialSurface, cadEmptyMaterialLibrary, cadMaterialChannels, cadReadMaterialSurface, cadReadNamedMaterial,
  type CadMaterialChannel, type CadMaterialChannelsOf, type CadMaterialImage, type CadMaterialLibrary, type CadMaterialSurface, type CadNamedMaterial,
} from '../materials/cadMaterialLibrary';
import type {CadModelMaterials} from '../modeling/cadModelMaterials';
import type {CadModelFaceMaterials} from '../modeling/cadModelFaceMaterials';
import {CadBlenderPropertyPanel} from './CadBlenderProperties';
import {CadPrincipledMaterialPanel} from './CadPrincipledMaterialPanel';
import type {CadPrincipledMaterial} from '../materials/cadPrincipledMaterial';
import {cadCompileShaderGraph} from '../materials/cadShaderProgram';

const ShaderEditor=lazy(()=>import('./CadShaderGraphDialog').then(module=>({default:module.CadShaderGraphDialog})));

const channels: Record<CadMaterialChannel, readonly [string, string]> = {
  baseColor: ['基础色', 'Base color'], roughness: ['粗糙度', 'Roughness'], metallic: ['金属度', 'Metallic'],
  normal: ['法线', 'Normal'], opacity: ['不透明度', 'Opacity'],
};
const valueFields = ['roughness', 'metallic', 'opacity', 'repeatMetres', 'normalStrength'] as const;
type Draft = Omit<CadNamedMaterial, 'surface'> & {surface: {color: string; principled?:CadPrincipledMaterial} & Record<typeof valueFields[number], string>};

function toDraft(material: CadNamedMaterial): Draft {
  const {surface} = material;
  return {...material, surface: {color: surface.color, roughness: String(surface.roughness), metallic: String(surface.metallic),
    opacity: String(surface.opacity), repeatMetres: String(surface.repeatMetres), normalStrength: String(surface.normalStrength),principled:surface.principled}};
}

type Props = {
  zh: boolean;
  visible: boolean;
  library?: CadMaterialLibrary;
  activeId?: string;
  assignments?: CadModelMaterials;
  faceAssignments?:CadModelFaceMaterials;
  seed: CadMaterialSurface;
  canEdit: boolean;
  canApply: boolean;
  onSave: (material: CadNamedMaterial, images: Readonly<Record<string, CadMaterialImage>>, apply: boolean) => boolean;
  onDelete: (id: string) => boolean;
};

export function CadNamedMaterialEditor({zh, visible, library = cadEmptyMaterialLibrary, activeId, assignments,faceAssignments,
  seed, canEdit, canApply, onSave, onDelete}: Props) {
  const id = useId();
  const [draft, setDraft] = useState<Draft | null>(() => activeId && library.materials[activeId] ? toDraft(library.materials[activeId]) : null);
  const [added, setAdded] = useState<Readonly<Record<string, CadMaterialImage>>>({});
  const [uploading, setUploading] = useState<CadMaterialChannel | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [graphOpen,setGraphOpen]=useState(false);
  const version = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadTarget = useRef<CadMaterialChannel | null>(null);
  useEffect(() => () => {version.current++;}, []);

  const materials = Object.values(library.materials);
  const saved = draft ? library.materials[draft.id] : undefined;
  const images = useMemo(() => ({...library.images, ...added}), [library.images, added]);
  const maps = draft?.maps;
  const previewImages = useMemo<CadMaterialChannelsOf<CadMaterialImage>>(() => Object.fromEntries(cadMaterialChannels.flatMap(channel => {
    const image = images[maps?.[channel] ?? ''];
    return image ? [[channel, image]] as const : [];
  })), [maps, images]);
  const fieldValues = draft?.surface;
  const graph=draft?.graph;
  const program=useMemo(()=>cadCompileShaderGraph(graph),[graph]);
  const graphImages=useMemo(()=>program?.textures.map(texture=>images[texture.id]),[program,images]);
  const surface = useMemo(() => fieldValues && cadReadMaterialSurface({color: fieldValues.color,principled:fieldValues.principled,
    ...Object.fromEntries(valueFields.map(key => [key, fieldValues[key].trim() ? Number(fieldValues[key]) : NaN])),
  }), [fieldValues]);
  const material = surface && draft ? cadReadNamedMaterial({...draft, surface}) : null;
  const selectedValue = saved?.id ?? (draft ? 'new' : '');
  const linkedObjects=draft?new Set([
    ...Object.entries(assignments??{}).flatMap(([id,value])=>'materialId' in value&&value.materialId===draft.id?[id]:[]),
    ...Object.entries(faceAssignments??{}).flatMap(([id,value])=>value.slots.includes(draft.id)?[id]:[]),
  ]).size:0;
  const canCreate = canEdit && materials.length < CAD_MATERIAL_LIBRARY_LIMIT;
  const cannotEdit = !canEdit || Boolean(uploading);
  const lang = zh ? 0 : 1;

  function start(value: CadNamedMaterial | null) {
    version.current++;
    setGraphOpen(false);
    setDraft(value ? toDraft(value) : null);
    setUploading(null);
    setAdded({});
    setError('');
    setNotice('');
  }
  function create(copy?: CadNamedMaterial) {
    if (!canCreate) return;
    const names = new Set(materials.map(value => value.name));
    const base = copy ? `${copy.name.slice(0, 74)} ${zh ? '副本' : 'Copy'}` : (zh ? '材质' : 'Material');
    let name = copy ? base : `${base} 1`;
    for (let suffix = copy ? 1 : 2; names.has(name); ++suffix) name = `${base} ${suffix}`;
    const additions = added;
    start({id: `mat-${crypto.randomUUID()}`, name, surface: copy?.surface ?? seed, maps: copy?.maps ?? {},graph:copy?.graph});
    if (copy) setAdded(additions);
  }
  async function importGraphImage(file:File) {
    const captured=version.current;
    const image=await cadImportMaterialImage(file);
    if(captured!==version.current)throw Error('Material changed during texture import.');
    setAdded(previous=>Object.hasOwn(library.images,image.id)?previous:{...previous,[image.id]:image});
    return image;
  }
  function field(key: 'color' | typeof valueFields[number], value: string) {
    setDraft(previous => previous && {...previous, surface: {...previous.surface, [key]: value}});
    setNotice('');
  }
  function link(channel: CadMaterialChannel, image: string) {
    setDraft(previous => {
      if (!previous) return previous;
      const next = {...previous.maps};
      if (image) next[channel] = image;
      else delete next[channel];
      return {...previous, maps: next};
    });
    setNotice('');
  }
  async function importImage(file: File, channel: CadMaterialChannel) {
    const revision = ++version.current;
    setUploading(channel);
    setError('');
    try {
      const image = await cadImportMaterialImage(file);
      if (revision !== version.current) return;
      setAdded(previous => Object.hasOwn(library.images, image.id) ? previous : {...previous, [image.id]: image});
      link(channel, image.id);
    } catch {
      if (revision === version.current) setError(zh ? '请选择 PNG 或 JPEG（2 MiB 以内），或单层 OpenEXR（7 MiB 以内）。边长上限为 2048 像素。'
        : 'Choose PNG or JPEG up to 2 MiB, or a single-layer OpenEXR up to 7 MiB. The maximum side is 2048 pixels.');
    } finally {
      if (revision === version.current) setUploading(null);
    }
  }
  function save(apply: boolean) {
    if (!material || cannotEdit || (apply && !canApply)) return;
    setError('');
    try {
      if (!onSave(material, added, apply)) {
        setError(zh ? '当前场景无法保存材质。' : 'The scene is unavailable for material changes.');
        return;
      }
      start(material);
      setNotice(apply ? (zh ? '已应用材质' : 'Material applied') : (zh ? '已保存材质' : 'Material saved'));
    } catch {
      setError(zh ? '无法保存材质。请检查贴图或材质库容量。' : 'Unable to save the material. Check the textures and library capacity.');
    }
  }

  const valueLabels = {
    roughness: channels.roughness[lang], metallic: channels.metallic[lang], opacity: channels.opacity[lang],
    repeatMetres: zh ? '平铺周期（米）' : 'Tile size (m)', normalStrength: zh ? '法线强度' : 'Normal strength',
  };

  return <CadBlenderPropertyPanel title={zh ? '自定义材质' : 'Custom materials'} icon="tint" summary={materials.length || undefined}>
    <div className="cad-material-library">
      <HTMLSelect fill aria-label={zh ? '已保存的材质' : 'Saved materials'} value={selectedValue}
        options={[{value: '', label: zh ? '选择材质' : 'Select material'},
          ...(draft && !saved ? [{value: 'new', label: draft.name || (zh ? '新材质' : 'New material')}] : []),
          ...materials.map(value => ({value: value.id, label: value.name}))]}
        onChange={event => start(library.materials[event.currentTarget.value] ?? null)} />
      <Button small icon="add" disabled={!canCreate} text={zh ? '新建' : 'New'} aria-label={zh ? '新建材质' : 'New material'} onClick={() => create()} />
      {saved ? <Button small minimal icon="duplicate" disabled={!material || !canCreate} title={zh ? '复制材质' : 'Duplicate material'}
        aria-label={zh ? '复制材质' : 'Duplicate material'} onClick={() => {if (material) create(material);}} /> : null}
    </div>
    {draft ? <div className="cad-material-editor">
      <CadMaterialPreview active={visible&&!graphOpen} surface={surface || saved?.surface || cadDefaultMaterialSurface} images={previewImages} graph={program} graphImages={graphImages} zh={zh} />
      <FormGroup label={zh ? '材质名称' : 'Material name'} labelFor={`${id}-name`}>
        <InputGroup id={`${id}-name`} value={draft.name} maxLength={96} disabled={!canEdit} onChange={event => {
          const name = event.currentTarget.value;
          setDraft(previous => previous && {...previous, name});
          setNotice('');
        }} />
      </FormGroup>
      <div className="cad-material-actions cad-material-commit">
        <Button small intent="primary" text={zh ? '应用到所选' : 'Apply to selection'} disabled={!material || !canApply || cannotEdit} onClick={() => save(true)} />
        <Button small text={zh ? '保存材质' : 'Save material'} disabled={!material || cannotEdit} onClick={() => save(false)} />
        {saved ? <Button small minimal icon="trash" disabled={cannotEdit} title={zh ? '删除材质并清除引用' : 'Delete material and clear its assignments'}
          aria-label={zh ? '删除材质' : 'Delete material'} onClick={() => {
            if (onDelete(saved.id)) start(null);
            else setError(zh ? '当前场景无法删除材质。' : 'The scene is unavailable for material changes.');
          }} /> : null}
      </div>
      {linkedObjects > 0 && <p className="cad-material-members">{zh ? `已用于 ${linkedObjects} 个构件` : `Used by ${linkedObjects} ${linkedObjects === 1 ? 'object' : 'objects'}`}</p>}
      {notice && <p className="cad-material-members" role="status">{notice}</p>}
      <div className="cad-material-fields">
        <FormGroup label={channels.baseColor[lang]} labelFor={`${id}-color`}>
          <InputGroup id={`${id}-color`} type="color" value={draft.surface.color} disabled={!canEdit} onChange={event => field('color', event.currentTarget.value)} />
        </FormGroup>
        {valueFields.map(key => {
          const repeat = key === 'repeatMetres', min = repeat ? .01 : 0, max = repeat ? 100 : key === 'normalStrength' ? 2 : 1;
          return <FormGroup key={key} label={valueLabels[key]} labelFor={`${id}-${key}`}>
            <div className="cad-material-field-value">
              {!repeat && <Slider min={min} max={max} stepSize={.01} labelRenderer={false} disabled={!canEdit}
                handleHtmlProps={{'aria-label': valueLabels[key]}} value={Math.max(min, Math.min(max, Number(draft.surface[key]) || 0))}
                onChange={value => field(key, String(Number(value.toFixed(2))))} />}
              <InputGroup id={`${id}-${key}`} type="number" min={min} max={max} step="any" value={draft.surface[key]} disabled={!canEdit}
                onChange={event => field(key, event.currentTarget.value)} />
            </div>
          </FormGroup>;
        })}
      </div>
      <CadPrincipledMaterialPanel zh={zh} value={draft.surface.principled} disabled={!canEdit} onChange={principled=>{
        setDraft(previous=>previous&&{...previous,surface:{...previous.surface,principled}});
        setNotice('');
      }}/>
      <CadBlenderPropertyPanel title={zh ? '着色节点' : 'Shader nodes'} icon="diagram-tree" defaultOpen={false} summary={Object.keys(draft.maps).length || undefined}>
        <div className="cad-material-actions cad-material-graph-actions">
          <Button small icon="diagram-tree" text={zh?'打开节点编辑器':'Open shader editor'} disabled={cannotEdit||!surface} onClick={()=>setGraphOpen(true)}/>
          {graph&&<Button small minimal icon="cross" text={zh?'移除节点图':'Remove shader graph'} disabled={cannotEdit} onClick={()=>{
            setDraft(previous=>previous&&{...previous,graph:undefined});setNotice('');
          }}/>}
        </div>
        <div className="cad-material-node">
          <div className="cad-material-node-heading">{zh ? 'PBR 表面' : 'PBR surface'}</div>
          {cadMaterialChannels.map(channel => <div className="cad-material-node-port" key={channel} data-linked={Boolean(draft.maps[channel])}>
            <label htmlFor={`${id}-${channel}-map`}>{channels[channel][lang]}</label>
            <div className="cad-material-node-input">
              <HTMLSelect id={`${id}-${channel}-map`} fill value={draft.maps[channel] ?? ''} disabled={cannotEdit}
                aria-label={`${channels[channel][lang]} ${zh ? '贴图' : 'texture'}`}
                options={[{value: '', label: zh ? '未连接' : 'Unlinked'}, ...Object.values(images).map(image => ({value: image.id, label: image.name}))]}
                onChange={event => link(channel, event.currentTarget.value)} />
              <Button minimal small icon="folder-open" disabled={cannotEdit} loading={uploading === channel}
                title={zh ? '导入贴图' : 'Import image texture'} aria-label={zh ? `导入${channels[channel][0]}贴图` : `Import ${channels[channel][1].toLowerCase()} texture`}
                onClick={() => {uploadTarget.current = channel; fileInput.current?.click();}} />
            </div>
          </div>)}
        </div>
        <div className="cad-material-node-wire" aria-hidden="true" />
        <div className="cad-material-node cad-material-node-output"><Icon icon="log-out" size={12}/>{zh ? '材质输出' : 'Material output'}</div>
        <input type="file" hidden ref={fileInput} accept={CAD_MATERIAL_IMAGE_ACCEPT} onChange={event => {
          const file = event.currentTarget.files?.[0], channel = uploadTarget.current;
          event.currentTarget.value = '';
          uploadTarget.current = null;
          if (channel && file && !cannotEdit) void importImage(file, channel);
        }} />
      </CadBlenderPropertyPanel>
    </div> : null}
    {graphOpen&&draft&&surface&&canEdit&&<Suspense fallback={null}>
      <ShaderEditor zh={zh} initial={graph} surface={surface} images={images} mappedImages={previewImages} onImport={importGraphImage}
        onClose={()=>setGraphOpen(false)} onUse={next=>{setDraft(previous=>previous&&{...previous,graph:next});setNotice('');setGraphOpen(false);}}/>
    </Suspense>}
    {error ? <Callout className="cad-model-error cad-material-error" intent="danger" role="alert">{error}</Callout> : null}
  </CadBlenderPropertyPanel>;
}
