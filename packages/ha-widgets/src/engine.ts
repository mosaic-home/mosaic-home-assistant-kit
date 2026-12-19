/**
 * The entry point native code calls, bundled into one script for Android's JavaScript engine (no DOM,
 * no modules). Native code evaluates the bundle, then calls these with JSON and gets JSON back:
 *
 *   MosaicWidgets.needs('{"config": …, "context": …}')          → Need[]
 *   MosaicWidgets.build('{"config": …, "data": …, "context": …}') → View
 *   MosaicWidgets.types()                                         → WidgetTypeInfo[]
 */
import { buildView, needsFor, typeInfo, WIDGET_TYPES } from './catalog.ts';
import type { WidgetConfig, WidgetContext, WidgetData } from './types.ts';

interface NeedsInput {
  config: WidgetConfig;
  context: WidgetContext;
}

interface BuildInput extends NeedsInput {
  data: WidgetData;
}

const engine = {
  version: 2,
  needs(input: string): string {
    const { config, context } = JSON.parse(input) as NeedsInput;
    return JSON.stringify(needsFor(config, context));
  },
  build(input: string): string {
    const { config, data, context } = JSON.parse(input) as BuildInput;
    return JSON.stringify(buildView(config, data, context));
  },
  types(): string {
    return JSON.stringify(WIDGET_TYPES.map(typeInfo));
  },
};

(globalThis as unknown as { MosaicWidgets: typeof engine }).MosaicWidgets = engine;
