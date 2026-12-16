# KubeOrch UI

[![Apache 2.0 License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)
[![CNCF Aspiring](https://img.shields.io/badge/CNCF-Aspiring-blue.svg)](https://www.cncf.io/projects/)

Visual interface for KubeOrch - Kubernetes made simple through drag-and-drop.

OpenCost connections are managed at **Integrations > OpenCost connections**.
Owners/admins can create a direct HTTPS or private Agent connection, rename it,
replace complete credentials, test provider health and confirm removal. Stored
credentials never populate the form; workspace/user switches clear secret input.
Unavailable providers remain visible with their actual last-check status.
Concurrent changes require a refresh, and an identical failed request retains
its original idempotency key. Private creation uses an existing workspace/environment
Agent registration with `costs.read` permission. This UI does not install OpenCost
or claim that observed allocations have reconciled against a live provider.

## 🎯 Vision

Make Kubernetes accessible to everyone. No YAML, no complexity - just drag components, connect them visually, and deploy with one click.

## 🚀 What is KubeOrch UI?

The intuitive frontend that makes Kubernetes visual and simple:

- **Visual Workflow Canvas** - Drag and drop services, draw connections
- **150+ Components** - Pre-configured databases, apps, ML platforms
- **Optional Extensions** - Authoring catalog for monitoring, logging, and security CRDs
- **Auto-Connection** - Services wire themselves together intelligently
- **Smart Defaults** - Everything works with sensible defaults

## ✨ Key Features

- 🎨 **Drag & Drop Designer** - Visual workflow creation with connection lines
- 🔌 **Smart Connections** - Auto-detect compatible services and ports
- 📦 **Component Library** - PostgreSQL, Redis, Kafka, and 150+ more
- 🚀 **Visual Deploy** - Transform visual design to running services
- 📊 **Real-time Logs** - Stream container logs from all services
- 🎯 **Extension Catalog** - Browse experimental manifest-authoring extensions (see [What Counts As An Integration](https://github.com/KubeOrch/community/blob/main/ROADMAP.md#what-counts-as-an-integration) for the integration contract)

## 🛠️ Tech Stack

- **Framework**: Next.js 15 with TypeScript
- **UI Components**: shadcn/ui + Radix UI
- **Styling**: Tailwind CSS v4
- **Canvas**: React Flow
- **State**: Zustand
- **Real-time**: WebSocket

## 🚦 Quick Start

```bash
# Clone the repository
git clone https://github.com/KubeOrch/ui.git
cd ui

# Install dependencies
npm install

# Start development server
npm run dev
```

Open http://localhost:3001

Production container platforms, runtime API configuration, immutable digest
verification, and attestations are documented in
[docs/RELEASE.md](docs/RELEASE.md).

## 📁 Project Structure

```
ui/
├── app/            # Next.js app directory
├── components/     # UI components
│   ├── canvas/     # Workflow designer
│   ├── palette/    # Component library
│   └── ui/         # Base components
├── stores/         # State management
└── lib/            # Utilities
```

## 🎨 UI Philosophy

- **Progressive Disclosure** - Show complexity only when needed
- **Smart Defaults** - Everything works out-of-the-box
- **Visual Feedback** - Instant validation and suggestions
- **Smart Defaults** - Optional advanced settings

## 🤝 Contributing

We welcome contributions! See the [contributing guide](https://github.com/KubeOrch/.github/blob/main/CONTRIBUTING.md).

## 📄 License

[Apache 2.0](LICENSE)
