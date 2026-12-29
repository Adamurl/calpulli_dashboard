import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { useRef } from "react";
import { DropdownMenuContent } from "../../shared/ui/dropdown-menu";

const screens = [
  ["link", "Email"],
  ["expired", "Expired link"],
  ["code", "Code"],
  ["details", "Details"],
  ["spots", "Spots"],
  ["complete", "Confirmation"],
] as const;
export type Step = (typeof screens)[number][0];

const popups = [
  [
    "Invitation",
    [
      [
        "Invalid invitation",
        "error",
        "This link is unavailable. Contact the event team for a new invitation.",
      ],
      [
        "Code sent",
        "success",
        "If this invitation is valid, a code has been sent.",
      ],
    ],
  ],
  [
    "Verification",
    [
      [
        "Too many attempts",
        "error",
        "Please wait before trying again. If access remains unavailable, contact the event team for a new link.",
      ],
      [
        "Request failed",
        "error",
        "We couldn't complete that request. Please try again or contact the event team.",
      ],
    ],
  ],
  [
    "Spot selection",
    [
      ["Adjacent spots", "dialog", ""],
      [
        "Spots held",
        "success",
        "Spots held. Confirm before the timer expires.",
      ],
      [
        "Spot unavailable",
        "error",
        "A spot is no longer available, or your hold has expired. Please refresh and try again.",
      ],
      [
        "Session expired",
        "error",
        "Session expired. Request a new code to continue.",
      ],
    ],
  ],
  [
    "Receipt",
    [
      ["Reservation saved", "success", "Reservation saved."],
      ["Email sent", "success", "Reservation saved. Confirmation email sent."],
      [
        "Print receipt",
        "success",
        "Reservation saved. You can print your receipt below.",
      ],
    ],
  ],
] as const;

export function PreviewControls({
  step,
  onScreen,
  onPopup,
}: {
  step: Step;
  onScreen: (target: Step) => void;
  onPopup: (type: "error" | "success" | "dialog", text: string) => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger ref={triggerRef} className="booking-preview-menu">
        Preview controls <ChevronDown size={13} />
      </Menu.Trigger>
      <DropdownMenuContent
        align="end"
        sideOffset={() => {
          const trigger = triggerRef.current;
          const header = trigger?.closest("header");
          if (!trigger || !header) return 9;
          return (
            header.getBoundingClientRect().bottom -
            trigger.getBoundingClientRect().bottom +
            9
          );
        }}
        className="dropdown-menu-content sidebar-module-menu booking-preview-popup"
        aria-label="Preview controls"
      >
        <Menu.Group>
          <Menu.GroupLabel className="booking-preview-label">
            Screens
          </Menu.GroupLabel>
          {screens.map(([target, label]) => (
            <Menu.Item
              key={target}
              className="dropdown-menu-item"
              aria-current={step === target ? "step" : undefined}
              onClick={() => onScreen(target)}
            >
              {label}
              {step === target && <Check size={14} />}
            </Menu.Item>
          ))}
        </Menu.Group>
        <Menu.Group>
          <Menu.GroupLabel className="booking-preview-label">
            Pop-ups
          </Menu.GroupLabel>
          {popups.map(([group, messages]) => (
            <Menu.SubmenuRoot key={group}>
              <Menu.SubmenuTrigger className="dropdown-menu-item">
                {group}
                <ChevronRight size={13} />
              </Menu.SubmenuTrigger>
              <DropdownMenuContent
                side="right"
                sideOffset={17}
                aria-label={group}
                className="dropdown-menu-content sidebar-module-menu booking-preview-popup"
              >
                {messages.map(([name, type, text]) => (
                  <Menu.Item
                    key={name}
                    className="dropdown-menu-item"
                    onClick={() => onPopup(type, text)}
                  >
                    {name}
                  </Menu.Item>
                ))}
              </DropdownMenuContent>
            </Menu.SubmenuRoot>
          ))}
        </Menu.Group>
        <p>Preview only. No emails or reservations.</p>
      </DropdownMenuContent>
    </Menu.Root>
  );
}
