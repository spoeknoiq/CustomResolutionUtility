import type { DataBlock } from '../types';

export interface DataBlockTemplate {
  type: string;
  label: string;
  summary: string;
}

export const DATA_BLOCK_TEMPLATES: DataBlockTemplate[] = [
  { type: 'video', label: 'CTA detailed resolutions', summary: '4K / 1440p / 1080p resolutions advertised to the TV' },
  { type: 'hdmi', label: 'HDMI 2.0', summary: 'TMDS 600 MHz · SCDC · 4:2:0' },
  { type: 'hdmi-vendor', label: 'HDMI vendor', summary: 'Deep Color · xvYCC · 3D content' },
  { type: 'freesync', label: 'FreeSync range', summary: 'VRR range 48 – 144 Hz' },
  { type: 'audio', label: 'LPCM audio', summary: '2 channels · 32/44.1/48 kHz · 16/20/24-bit' },
  { type: 'speaker', label: 'Speaker allocation', summary: 'Front left / right' },
  { type: 'colorimetry', label: 'Colorimetry', summary: 'BT.2020 YCbCr · DCI-P3' },
  { type: 'video-cap', label: 'Video capabilities', summary: 'Adaptive selection · gamut' },
  { type: 'ycbcr420', label: 'YCbCr 4:2:0', summary: 'Subsampled format supported' },
  { type: 'hdr', label: 'Static HDR', summary: 'HDR10 · SMPTE ST 2084' },
  { type: 'vtb', label: 'Extended standard resolutions', summary: 'VTB-EXT block' },
  { type: 'displayid', label: 'DisplayID Type I', summary: 'Detailed resolutions > 4095 px' },
];

export function makeDataBlock(id: string, type: string, label?: string, summary?: string): DataBlock {
  const tpl = DATA_BLOCK_TEMPLATES.find((t) => t.type === type);
  return {
    id,
    type,
    label: label ?? tpl?.label ?? type,
    summary: summary ?? tpl?.summary ?? '',
  };
}
