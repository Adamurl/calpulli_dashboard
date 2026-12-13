import type { ComponentProps } from "react";
import { cn } from "cn";
import "./kbd.css";

export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn("workspace-kbd", className)}
      {...props}
    />
  );
}

export function KbdGroup({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="kbd-group"
      className={cn("workspace-kbd-group", className)}
      {...props}
    />
  );
}
