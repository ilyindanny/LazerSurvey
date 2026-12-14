// Все инструменты по порядку кнопок. Новый инструмент — свой модуль рядом и строка здесь.
import { lineTool } from './line.ts';
import type { Tool } from './tool.ts';
import { wallTool } from './wall.ts';

export const TOOLS: Tool[] = [lineTool, wallTool];
export const toolById = (id: string | null): Tool | null => TOOLS.find(t => t.id === id) ?? null;
