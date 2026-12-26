// Все инструменты по порядку кнопок. Новый инструмент — свой модуль рядом и строка здесь.
import { lineTool } from './line.ts';
import type { Tool } from './tool.ts';
import { pointTools } from './point.ts';
import { vectorTool } from './vector.ts';
import { wallTool } from './wall.ts';

export const TOOLS: Tool[] = [lineTool, wallTool, ...pointTools, vectorTool];
/** Инструменты режима: архитектуры или образмерки (решение 020). */
export const toolsOf = (arch: boolean): Tool[] => TOOLS.filter(t => (t.mode === 'meas') !== arch);
export const toolById = (id: string | null): Tool | null => TOOLS.find(t => t.id === id) ?? null;
