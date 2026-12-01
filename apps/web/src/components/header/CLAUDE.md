# components/header/

> L2 | Parent: /CLAUDE.md

Public header shell and its account/menu controls.

Files

- Header.tsx: Sticky public header; desktop and mobile variants share `UserAvatar`, while mobile also renders `MobileMenu`.
- UserAvatar.tsx: Signed-in account trigger and dropdown. The account menu is capped to the viewport on narrow screens so a long account identity cannot widen the popper beyond the visible page.
- UserInfo.tsx: Account identity, user/admin links and sign-out recovery. Identity text uses a shrinkable flex column and anywhere-wrapping for complete long names/emails; the avatar stays fixed-size.
- MobileMenu.tsx: Mobile navigation dropdown.
- HeaderLinks.tsx / LoginButton.tsx / SidebarInsetHeader.tsx: Remaining header navigation and embedding primitives.
