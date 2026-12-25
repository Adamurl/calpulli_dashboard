import { Menu } from "@base-ui/react/menu";

export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;
export const DropdownMenuItem = Menu.Item;
export const DropdownMenuRadioGroup = Menu.RadioGroup;
export const DropdownMenuRadioItem = Menu.RadioItem;
export const DropdownMenuRadioItemIndicator = Menu.RadioItemIndicator;

export function DropdownMenuContent({
  container,
  align = "start",
  side = "bottom",
  sideOffset = 4,
  ...props
}: Menu.Popup.Props &
  Pick<Menu.Portal.Props, "container"> &
  Pick<Menu.Positioner.Props, "align" | "side" | "sideOffset">) {
  return (
    <Menu.Portal container={container}>
      <Menu.Positioner
        align={align}
        side={side}
        sideOffset={sideOffset}
        className="dropdown-menu-positioner"
      >
        <Menu.Popup
          data-slot="dropdown-menu-content"
          className="dropdown-menu-content"
          {...props}
        />
      </Menu.Positioner>
    </Menu.Portal>
  );
}
