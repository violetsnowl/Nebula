import type { IpcLike } from '../ipc';
import { RecommendationFlow, flowSources, type FlowFeedback, type FlowSource } from './recommendationFlow';
import { RecommendationSnapshots, constellationSources, type ConstellationSource } from './recommendationSnapshots';

export type RecommendationServices = { snapshots: RecommendationSnapshots; flow: RecommendationFlow };

export function registerRecommendationIpc(ipc: IpcLike, create: () => RecommendationServices): void {
  let enabled = false;
  let generation = 0;
  let services: RecommendationServices | undefined;
  const handle = (name: string, operation: (payload: Record<string, unknown>) => unknown) => {
    ipc.handle(`nebula:recommend:${name}`, async (_event, payload) => {
      try { return { ok: true, data: await operation(payload ?? {}) }; }
      catch (error) { return { ok: false, error: error instanceof Error ? error.message : 'recommendation-unavailable' }; }
    });
  };
  handle('enabled', () => enabled);
  handle('set-enabled', payload => {
    if (typeof payload.enabled !== 'boolean') throw new Error('invalid-enabled');
    if (enabled !== payload.enabled) {
      enabled = payload.enabled;
      generation++;
      if (!enabled) services?.flow.closeCurrent();
    }
    return enabled;
  });

  const use = (name: string, operation: (services: RecommendationServices, payload: Record<string, unknown>) => unknown) => handle(name, async payload => {
    if (!enabled) throw new Error('recommendation-disabled');
    const epoch = generation;
    const result = await operation(services ??= create(), payload);
    if (epoch !== generation) throw new Error('recommendation-disabled');
    return result;
  });
  const nonempty = (value: unknown) => {
    if (typeof value !== 'string' || !value || value.length > 200) throw new Error('invalid-id');
    return value;
  };
  const source = <T extends string>(sources: Record<T, string>, value: unknown): T => {
    if (typeof value !== 'string' || !Object.prototype.hasOwnProperty.call(sources, value)) throw new Error('invalid-source');
    return value as T;
  };
  use('constellation', ({snapshots}, payload) => snapshots.get(source<ConstellationSource>(constellationSources, payload.source)));
  use('flow-open', ({flow}, payload) => flow.open(source<FlowSource>(flowSources, payload.source), payload.options));
  use('flow-scenes', ({flow}, payload) => flow.scenes(source<FlowSource>(flowSources, payload.source)));
  use('flow-peek', ({flow}, payload) => flow.peek(nonempty(payload.id)));
  use('flow-fill', ({flow}, payload) => flow.fill(nonempty(payload.id)));
  use('flow-take', ({flow}, payload) => flow.take(nonempty(payload.id)));
  use('flow-played', ({flow}, payload) => flow.played(nonempty(payload.id), nonempty(payload.trackId)));
  use('flow-feedback', ({flow}, payload) => {
    const action = payload.action;
    if (action !== 'like' && action !== 'dislike' && action !== 'skip') throw new Error('invalid-feedback');
    return flow.feedback(nonempty(payload.id), nonempty(payload.trackId), action as FlowFeedback);
  });
  use('flow-close', ({flow}, payload) => flow.close(nonempty(payload.id)));
  use('flow-recent', ({flow}) => flow.recent());
}
