import type { LucideIcon } from "lucide-react";
import {
  Bell,
  Blocks,
  Container,
  FolderOpen,
  Home,
  Layout,
  Monitor,
  Package,
  Plug,
  Plus,
  Server,
  Settings,
  Shield,
  Upload,
  Workflow,
} from "lucide-react";

export type NavItem = {
  title: string;
  icon: LucideIcon;
  href: string;
  workspaceScoped?: boolean;
  keywords?: string[];
  submenu?: NavItem[];
};

export type PalettePage = {
  title: string;
  href: string;
  workspaceScoped?: boolean;
  keywords: string[];
};

export const navItems: NavItem[] = [
  {
    title: "Personal inbox",
    icon: Bell,
    href: "/dashboard/notifications",
    workspaceScoped: true,
    keywords: ["inbox", "messages", "notifications"],
  },
  {
    title: "Dashboard",
    icon: Home,
    href: "/dashboard",
    keywords: ["home", "overview"],
  },
  {
    title: "Applications",
    icon: Package,
    href: "/dashboard/applications",
    workspaceScoped: true,
    keywords: ["apps", "workspace"],
  },
  {
    title: "Cluster inventory",
    icon: Server,
    href: "/dashboard/inventory",
    workspaceScoped: true,
    keywords: ["observe", "inventory", "clusters", "resources"],
  },
  {
    title: "Builds",
    icon: Container,
    href: "/dashboard/build",
    workspaceScoped: true,
    keywords: ["build", "builds", "artifacts", "pipelines"],
  },
  {
    title: "Compose imports",
    icon: Upload,
    href: "/dashboard/imports",
    workspaceScoped: true,
    keywords: ["import", "compose", "docker"],
  },
  {
    title: "Connections",
    icon: Server,
    href: "/dashboard/clusters",
    submenu: [
      {
        title: "Direct connections",
        href: "/dashboard/direct-clusters",
        icon: Server,
        workspaceScoped: true,
        keywords: ["clusters", "inventory"],
      },
      {
        title: "Install Observe Agent",
        href: "/dashboard/clusters/new",
        icon: Package,
        workspaceScoped: true,
        keywords: ["cluster", "agent", "setup"],
      },
    ],
  },
  {
    title: "Workflow Designer",
    icon: Workflow,
    href: "/dashboard/workflow",
    submenu: [
      {
        title: "All Workflows",
        href: "/dashboard/workflow",
        icon: FolderOpen,
        workspaceScoped: true,
        keywords: ["workflow", "drafts"],
      },
      {
        title: "New Workflow",
        href: "/dashboard/workflow/new",
        icon: Plus,
        workspaceScoped: true,
        keywords: ["create", "workflow"],
      },
      {
        title: "Templates",
        href: "/dashboard/workflow/templates",
        icon: Layout,
        keywords: ["workflow", "catalog"],
      },
    ],
  },
  {
    title: "Integrations",
    icon: Blocks,
    href: "/dashboard/integrations",
    submenu: [
      {
        title: "OpenCost connections",
        href: "/dashboard/integrations/connections",
        icon: Plug,
        workspaceScoped: true,
        keywords: ["cost", "monitoring"],
      },
      {
        title: "Registries",
        href: "/dashboard/integrations/registries",
        icon: Container,
        workspaceScoped: true,
        keywords: ["registry", "docker", "images"],
      },
      {
        title: "Extensions",
        href: "/dashboard/integrations/plugins",
        icon: Plug,
        keywords: ["plugins", "catalog"],
      },
      {
        title: "Notifications",
        href: "/dashboard/integrations/notifications",
        icon: Bell,
        workspaceScoped: true,
        keywords: ["alerts", "channels"],
      },
    ],
  },
  {
    title: "Monitoring",
    icon: Monitor,
    href: "/dashboard/monitoring/alerts",
    submenu: [
      {
        title: "Alerts",
        href: "/dashboard/monitoring/alerts",
        icon: Shield,
        workspaceScoped: true,
        keywords: ["monitoring", "alerts"],
      },
    ],
  },
  {
    title: "Settings",
    icon: Settings,
    href: "/dashboard/settings",
    keywords: ["account", "preferences"],
  },
];

const accountPages: PalettePage[] = [
  {
    title: "Profile",
    href: "/dashboard/profile",
    keywords: ["account", "user", "avatar", "me"],
  },
];

export function navHref(
  item: { href: string; workspaceScoped?: boolean },
  workspaceId?: string
): string {
  if (!workspaceId || !item.workspaceScoped) return item.href;
  return `${item.href}?workspaceId=${encodeURIComponent(workspaceId)}`;
}

function flattenNav(items: NavItem[], parentTitle?: string): PalettePage[] {
  return items.flatMap(item => {
    if (item.submenu) {
      return flattenNav(item.submenu, item.title);
    }
    return [
      {
        title: item.title,
        href: item.href,
        workspaceScoped: item.workspaceScoped,
        keywords: [
          ...(parentTitle ? [parentTitle] : []),
          ...(item.keywords ?? []),
        ],
      },
    ];
  });
}

const flattenedNav = flattenNav(navItems);

export const palettePages: PalettePage[] = [
  ...flattenedNav,
  ...accountPages.filter(
    page => !flattenedNav.some(item => item.href === page.href)
  ),
];
