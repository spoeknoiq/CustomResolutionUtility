import { useMemo, useState } from 'react';
import { Blocks, Check, Info, Layers } from 'lucide-react';
import type { DataBlock, ExtensionBlock, ExtensionKind } from '../types';
import { DATA_BLOCK_TEMPLATES, makeDataBlock, type DataBlockTemplate } from '../data/blocks';
import { EXTENSION_KIND_DESCRIPTION, EXTENSION_KIND_LABEL, extensionSummary } from '../lib/format';
import { cloneData } from '../lib/slots';
import { newId } from '../lib/id';
import { Modal } from './Modal';
import { NumberField } from './NumberField';
import { useModalClose } from '../lib/exit';

interface ExtensionBlockModalProps {
  initial: ExtensionBlock | null;
  monitorLabel: string;
  onClose: () => void;
  onSave: (block: ExtensionBlock) => void;
}

const KINDS: ExtensionKind[] = ['cea-861', 'vtb-ext', 'displayid', 'default'];

function templatesFor(kind: ExtensionKind): DataBlockTemplate[] {
  if (kind === 'vtb-ext') return DATA_BLOCK_TEMPLATES.filter((t) => t.type === 'vtb');
  if (kind === 'displayid') return DATA_BLOCK_TEMPLATES.filter((t) => t.type === 'displayid');
  if (kind === 'default') return [];
  return DATA_BLOCK_TEMPLATES.filter((t) => t.type !== 'vtb' && t.type !== 'displayid');
}

function supportsDetailed(kind: ExtensionKind): boolean {
  return kind === 'cea-861' || kind === 'displayid';
}

function initialDataBlocks(initial: ExtensionBlock | null): DataBlock[] {
  if (initial) return cloneData(initial.dataBlocks);
  return ['video', 'hdmi', 'audio'].map((type) => {
    const template = DATA_BLOCK_TEMPLATES.find((t) => t.type === type);
    return makeDataBlock(newId('db'), type, template?.label, template?.summary);
  });
}

export function ExtensionBlockModal({ initial, monitorLabel, onClose, onSave }: ExtensionBlockModalProps) {
  const { closing, close } = useModalClose(onClose);
  const [kind, setKind] = useState<ExtensionKind>(initial?.kind ?? 'cea-861');
  const [detailedCount, setDetailedCount] = useState<number>(initial?.detailedResolutionCount ?? 4);
  const [dataBlocks, setDataBlocks] = useState<DataBlock[]>(() => initialDataBlocks(initial));

  const templates = useMemo(() => templatesFor(kind), [kind]);

  const changeKind = (next: ExtensionKind) => {
    if (next === kind) return;
    setKind(next);
    const allowed = new Set(templatesFor(next).map((t) => t.type));
    setDataBlocks((previous) => previous.filter((block) => allowed.has(block.type)));
  };

  const toggleTemplate = (template: DataBlockTemplate) => {
    setDataBlocks((previous) => {
      if (previous.some((block) => block.type === template.type)) {
        return previous.filter((block) => block.type !== template.type);
      }
      return [...previous, makeDataBlock(newId('db'), template.type, template.label, template.summary)];
    });
  };

  const count = Math.max(0, Math.min(31, Math.round(Number.isFinite(detailedCount) ? detailedCount : 0)));

  const preview: ExtensionBlock = {
    id: initial?.id ?? 'preview',
    kind,
    name: EXTENSION_KIND_LABEL[kind],
    dataBlocks,
    detailedResolutionCount: supportsDetailed(kind) ? count : undefined,
  };

  const save = () => {
    onSave({
      id: initial?.id ?? newId('ext'),
      kind,
      name: EXTENSION_KIND_LABEL[kind],
      dataBlocks: cloneData(dataBlocks),
      detailedResolutionCount: supportsDetailed(kind) ? count : undefined,
    });
  };

  return (
    <Modal
      closing={closing}
      size="lg"
      tone="violet"
      icon={<Blocks size={19} />}
      title={initial ? 'Edit extension block' : 'New extension block'}
      subtitle={`${monitorLabel} · an extension block describes extra capabilities in the EDID`}
      onClose={close}
      footer={
        <>
          <span className="modal__foot-note">Up to 7 extension blocks per monitor.</span>
          <div className="modal__foot-actions">
            <button type="button" className="btn btn--ghost" onClick={close}>
              Cancel
            </button>
            <button type="button" className="btn btn--primary" onClick={save}>
              <Check size={16} />
              {initial ? 'Save changes' : 'Add block'}
            </button>
          </div>
        </>
      }
    >
      <div className="section-title section-title--first">Block type</div>
      <div className="kind-grid" role="radiogroup" aria-label="Extension block type">
        {KINDS.map((item) => {
          const active = kind === item;
          return (
            <button
              key={item}
              type="button"
              role="radio"
              aria-checked={active}
              className={`kind-card ${active ? 'is-active' : ''}`}
              onClick={() => changeKind(item)}
            >
              <span className="kind-card__top">
                <span className="kind-card__name">{EXTENSION_KIND_LABEL[item]}</span>
                {active && <Check size={14} />}
              </span>
              <span className="kind-card__desc">{EXTENSION_KIND_DESCRIPTION[item]}</span>
            </button>
          );
        })}
      </div>

      {kind === 'vtb-ext' && (
        <div className="banner banner--info">
          <Info size={15} />
          <span>
            The VTB-EXT block is always placed last in the extension block list. Only one can exist.
          </span>
        </div>
      )}

      {supportsDetailed(kind) && (
        <>
          <div className="section-title">
            Detailed resolutions in the block
            <span className="section-title__hint">
              {kind === 'cea-861' ? 'Advertised to TVs and the HDMI chain' : 'Beyond 4095 px or 655.35 MHz'}
            </span>
          </div>
          <div className="inline-field">
            <NumberField
              ariaLabel="Number of detailed resolutions in the block"
              value={count}
              onChange={setDetailedCount}
              min={0}
              max={31}
              suffix="res."
              className="input--short"
            />
            <span className="inline-field__hint">
              {kind === 'cea-861'
                ? 'Each CTA resolution takes 18 bytes in the extension block.'
                : 'The DisplayID block can contain several types of video descriptors.'}
            </span>
          </div>
        </>
      )}

      <div className="section-title">
        Data blocks
        <span className="section-title__hint">
          {dataBlocks.length} selected of {templates.length}
        </span>
      </div>

      {templates.length === 0 ? (
        <div className="empty empty--compact">
          <span>The default block contains no data block: it only acts as a compatibility block.</span>
        </div>
      ) : (
        <div className="db-list">
          {templates.map((template) => {
            const existing = dataBlocks.find((block) => block.type === template.type);
            const checked = !!existing;
            return (
              <label key={template.type} className={`db-row ${checked ? 'is-checked' : ''}`}>
                <input type="checkbox" checked={checked} onChange={() => toggleTemplate(template)} />
                <span className="db-row__main">
                  <span className="db-row__label">{existing ? existing.label : template.label}</span>
                  <span className="db-row__summary">{existing ? existing.summary : template.summary}</span>
                </span>
                <span className="db-row__type mono">{template.type}</span>
              </label>
            );
          })}
        </div>
      )}

      <div className="summary-box">
        <span className="summary-box__icon">
          <Layers size={15} />
        </span>
        <div>
          <div className="summary-box__label">Block summary</div>
          <div className="summary-box__value">{extensionSummary(preview)}</div>
        </div>
      </div>
    </Modal>
  );
}
