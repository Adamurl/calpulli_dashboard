export const workspaceLocationChanged = "calpulli-location-changed";
export const beforeWorkspaceNavigation = "calpulli-before-navigation";

export function allowWorkspaceNavigation() {
  return window.dispatchEvent(
    new Event(beforeWorkspaceNavigation, { cancelable: true }),
  );
}
