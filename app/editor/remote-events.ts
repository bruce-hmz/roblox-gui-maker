import type { RemoteEventAction, SceneNode } from "./catalog";

export const MAX_REMOTE_EVENT_NAME = 50;
export const MAX_REMOTE_ARGUMENT = 200;

export function remoteEventNameError(eventName: string): string | null {
  const trimmedName = eventName.trim();
  if (!trimmedName) return "Event name is required.";
  if (trimmedName.length > MAX_REMOTE_EVENT_NAME) {
    return "Event name must be 50 characters or fewer.";
  }
  if (!/^[A-Za-z0-9_]+$/.test(trimmedName)) {
    return "Event name may contain only letters, numbers, and underscores.";
  }
  return null;
}

export function sanitizeRemoteEventAction(
  raw: unknown
): RemoteEventAction | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

  const action = raw as Record<string, unknown>;
  if (
    action.type !== "remoteEvent" ||
    typeof action.eventName !== "string" ||
    typeof action.argument !== "string"
  ) {
    return null;
  }

  const eventName = action.eventName.trim();
  if (
    remoteEventNameError(eventName) ||
    action.argument.length > MAX_REMOTE_ARGUMENT
  ) {
    return null;
  }

  return { type: "remoteEvent", eventName, argument: action.argument };
}

type RemoteEventButton = SceneNode & {
  cls: "TextButton";
  action: RemoteEventAction;
};

export function remoteEventButtons(scene: SceneNode[]): RemoteEventButton[] {
  return scene.filter(
    (node): node is RemoteEventButton => {
      if (node.cls !== "TextButton") return false;
      const action = node.action as Record<string, unknown> | undefined;
      if (
        action?.type !== "remoteEvent" ||
        typeof action.eventName !== "string" ||
        typeof action.argument !== "string"
      ) {
        return false;
      }
      return (
        action.eventName === action.eventName.trim() &&
        remoteEventNameError(action.eventName) === null &&
        action.argument.length <= MAX_REMOTE_ARGUMENT
      );
    }
  );
}

export function luauString(value: string): string {
  return `"${value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, (ch) =>
      `\\${String(ch.charCodeAt(0)).padStart(3, "0")}`
    )}"`;
}

export type RemoteEventBinding = {
  eventName: string;
  variable: string;
  arguments: string[];
};

export function collectRemoteEventBindings(
  scene: SceneNode[]
): RemoteEventBinding[] {
  const bindings: RemoteEventBinding[] = [];
  const bindingByName = new Map<string, { binding: RemoteEventBinding; seenArgs: Set<string> }>();

  for (const button of remoteEventButtons(scene)) {
    let entry = bindingByName.get(button.action.eventName);
    if (!entry) {
      const binding: RemoteEventBinding = {
        eventName: button.action.eventName,
        variable: `remote${bindings.length}`,
        arguments: [],
      };
      entry = { binding, seenArgs: new Set() };
      bindings.push(binding);
      bindingByName.set(binding.eventName, entry);
    }
    if (!entry.seenArgs.has(button.action.argument)) {
      entry.seenArgs.add(button.action.argument);
      entry.binding.arguments.push(button.action.argument);
    }
  }

  return bindings;
}
