import { ArrowDown, ArrowUp, Eraser, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';

export interface PanelActionsProps {
  addDisabled?: boolean;
  editDisabled?: boolean;
  deleteDisabled?: boolean;
  clearDisabled?: boolean;
  resetDisabled?: boolean;
  upDisabled?: boolean;
  downDisabled?: boolean;
  onAdd?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onClear?: () => void;
  onReset?: () => void;
  onUp?: () => void;
  onDown?: () => void;
}

export function PanelActions({
  addDisabled,
  editDisabled,
  deleteDisabled,
  clearDisabled,
  resetDisabled,
  upDisabled,
  downDisabled,
  onAdd,
  onEdit,
  onDelete,
  onClear,
  onReset,
  onUp,
  onDown,
}: PanelActionsProps) {
  return (
    <div className="panel-toolbar">
      <button type="button" className="tbtn tbtn--accent" onClick={onAdd} disabled={addDisabled}>
        <Plus size={13} />
        Add
      </button>
      <button type="button" className="tbtn" onClick={onEdit} disabled={editDisabled}>
        <Pencil size={12} />
        Edit
      </button>
      <button type="button" className="tbtn" onClick={onDelete} disabled={deleteDisabled}>
        <Trash2 size={12} />
        Delete
      </button>
      <span className="tbtn-sep" aria-hidden="true" />
      <button type="button" className="tbtn" onClick={onClear} disabled={clearDisabled}>
        <Eraser size={12} />
        Clear all
      </button>
      <button type="button" className="tbtn" onClick={onReset} disabled={resetDisabled}>
        <RotateCcw size={12} />
        Reset
      </button>
      <span className="panel-toolbar__spacer" />
      <button
        type="button"
        className="tbtn tbtn--icon"
        onClick={onUp}
        disabled={upDisabled}
        title="Move up"
        aria-label="Move item up"
      >
        <ArrowUp size={13} />
      </button>
      <button
        type="button"
        className="tbtn tbtn--icon"
        onClick={onDown}
        disabled={downDisabled}
        title="Move down"
        aria-label="Move item down"
      >
        <ArrowDown size={13} />
      </button>
    </div>
  );
}
