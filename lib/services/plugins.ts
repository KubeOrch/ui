export type PluginCategory =
  | "virtualization"
  | "networking"
  | "storage"
  | "monitoring"
  | "security"
  | "workflow"
  | "database"
  | "messaging"
  | "backup"
  | "cicd"
  | "ml"
  | "policy"
  | "scaling";

export type PluginStatus = "enabled" | "disabled";

export interface PluginNodeField {
  id: string;
  label: string;
  type: string;
  required: boolean;
  default?: string;
  options?: string[];
  placeholder?: string;
}

export interface PluginNodeType {
  name: string;
  displayName: string;
  description: string;
  icon: string;
  category: string;
  fields: PluginNodeField[];
  defaultYaml?: string;
}

export interface Plugin {
  id: string;
  name: string;
  displayName: string;
  description: string;
  category: PluginCategory;
  icon: string;
  version: string;
  crdGroup: string;
  crdKinds: string[];
  nodeTypes: PluginNodeType[];
  createdAt: string;
  updatedAt: string;
}
