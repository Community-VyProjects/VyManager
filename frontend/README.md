# VyManager Frontend

Modern Next.js 16 frontend for VyOS router management.

## 🎨 Tech Stack

- **Framework**: Next.js 16 (App Router)
- **Language**: TypeScript
- **Styling**: Tailwind CSS v4
- **UI Components**: shadcn/ui (Radix UI primitives)
- **Icons**: Lucide React
- **Theme**: Dark mode (enforced)

## 🚀 Quick Start

### Development

```bash
# Install dependencies
npm install

# Configure environment
cp .env.example .env.local
# Edit .env.local as needed

# Run development server
npm run dev
```

Visit http://localhost:3000

### Production / Docker

The `BACKEND_URL` environment variable is **runtime configurable** - no rebuild required.

```bash
# Docker Compose (default)
BACKEND_URL=http://backend:8000

# Separate backend server
BACKEND_URL=http://your-backend-ip:8000

# Local development
BACKEND_URL=http://localhost:8000
```

## 📁 Project Structure

```
frontend/
├── src/
│   ├── app/                      # Next.js App Router pages
│   │   ├── firewall/
│   │   │   ├── groups/          # Firewall groups management
│   │   │   └── policies/        # Firewall rules management
│   │   ├── network/
│   │   │   └── interfaces/      # Interface management
│   │   ├── layout.tsx           # Root layout (dark mode)
│   │   └── page.tsx             # Dashboard
│   ├── components/
│   │   ├── layout/              # Layout components
│   │   │   ├── Sidebar.tsx      # Navigation sidebar
│   │   │   └── AppLayout.tsx    # Main layout wrapper
│   │   ├── firewall/            # Firewall modals/components
│   │   ├── network/             # Network modals/components
│   │   └── ui/                  # shadcn/ui components
│   └── lib/
│       ├── api/                 # API service layer
│       │   ├── client.ts        # Base API client
│       │   ├── firewall-groups.ts
│       │   ├── ethernet.ts
│       │   └── types/           # TypeScript types
│       └── utils.ts             # Utility functions
├── public/                       # Static assets
├── package.json
└── next.config.ts               # Next.js config
```

## 🔌 API Integration

### API Client Pattern

All API calls use a centralized client with service-specific modules:

**Base Client** (`src/lib/api/client.ts`):
```typescript
export const apiClient = new ApiClient();
```

**Service Layer** (`src/lib/api/[service].ts`):
```typescript
import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";

class ServiceName {
  async getConfig() {
    return apiClient.get("/endpoint/config");
  }

  async batchConfigure(request) {
    // Throws the router's error when the batch was refused
    return throwIfFailed(await apiClient.post("/endpoint/batch", request));
  }
}

export const serviceName = new ServiceName();
```

### Using Services in Components

```typescript
import { firewallGroupsService } from "@/lib/api/firewall-groups";

// Get capabilities (version-specific features)
const capabilities = await firewallGroupsService.getCapabilities();

// Get data
const config = await firewallGroupsService.getConfig();

// Create/update: the draft is the form, the client sends only what changed and
// throws when the router refuses it
await firewallGroupsService.createGroup(draft);
await firewallGroupsService.updateGroup(group, draft);
```

### API Proxy

The frontend uses Next.js API route handlers to proxy requests to the backend:

- Browser calls `/api/*` → API routes proxy to `BACKEND_URL`
- `BACKEND_URL` is read at **runtime** (not baked into the build)
- Default: `http://backend:8000` (for Docker Compose)

## 🎨 Styling Guidelines

### Tailwind CSS v4

Use utility classes with design tokens from `globals.css`:

```tsx
// Colors
<div className="bg-background text-foreground" />
<div className="bg-card text-card-foreground" />
<div className="bg-primary text-primary-foreground" />
<div className="bg-destructive text-destructive-foreground" />

// States
<div className="hover:bg-accent hover:text-accent-foreground" />
<div className="border border-border" />
```

### Component Patterns

**Page Layout:**
```tsx
import { AppLayout } from "@/components/layout/AppLayout";

export default function Page() {
  return (
    <AppLayout>
      <div className="mb-8">
        <h1 className="text-3xl font-bold">Page Title</h1>
        <p className="text-muted-foreground mt-2">Description</p>
      </div>
      {/* Page content */}
    </AppLayout>
  );
}
```

**Using `cn()` utility:**
```tsx
import { cn } from "@/lib/utils";

<div className={cn(
  "base-classes",
  isActive && "active-classes",
  variant === "primary" && "primary-classes"
)} />
```

## 🧩 Adding shadcn/ui Components

```bash
# Add a component
npx shadcn@latest add [component-name]

# Examples
npx shadcn@latest add dialog
npx shadcn@latest add table
npx shadcn@latest add badge
```

Components are added to `src/components/ui/` and can be customized.

## 📋 Version-Aware Features

The frontend adapts to VyOS version capabilities:

```typescript
// Fetch capabilities from backend
const capabilities = await service.getCapabilities();

// Show a control only where the router has the leaf
{capabilities.features.interface_patterns && <InterfacePatterns />}

// Offer only the options this version has
{supportedGroupTypes(capabilities).map(({ type, message }) => (
  <SelectItem key={type} value={type}>{t(`types.${message}`)}</SelectItem>
))}
```

**Pattern for Modals:**
- Pass `capabilities` prop to modals
- Offer only the options the capabilities list as supported, and show a control only where its `capabilities.features` flag is on
- Read the bounds of a number from `capabilities.ranges`, for the field and for the save check
- Show/hide UI elements dynamically

## 🔄 State Management Pattern

### After Mutations

The client throws when the router refuses a save, so the dialog stays open with the error. The page re-reads the config in `onSuccess`:

```typescript
import { caughtMessage } from "@/lib/api-error";

const handleSubmit = async () => {
  setError(null);
  setSaving(true);
  try {
    await service.createSomething(data);
  } catch (err) {
    setError(caughtMessage(err, t("create.failed")));
    return;
  } finally {
    setSaving(false);
  }
  onOpenChange(false);
  onSuccess();
};
```

### Modal Pattern

```typescript
interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: Capabilities | null;  // For version-aware features
}

export function Modal({ open, onOpenChange, onSuccess, capabilities }: ModalProps) {
  const t = useTranslations("feature");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // handleSubmit as above

  // Esc or a click outside must not close the dialog while it saves
  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      ...
      <FormErrorLine message={error} />
    </Dialog>
  );
}
```

## 📝 TypeScript

### Best Practices

- **Strict mode enabled** - No `any` types
- **Define interfaces** for all data structures
- **Type API responses** using types from `src/lib/api/types/`
- **Use optional chaining** for nullable values

### Type Files

Types are organized by feature in `src/lib/api/types/`:

```typescript
// src/lib/api/types/[feature].ts
export interface FeatureConfig {
  name: string;
  value: string | null;
}

export interface FeatureCapabilities {
  version: string;
  features: Record<string, boolean>;
}

export interface BatchOperation {
  op: string;
  value?: string;
}
```

## 🧪 Development

### Type Checking

```bash
# Check types
npx tsc --noEmit

# Watch mode
npx tsc --noEmit --watch
```

### Linting

```bash
# ESLint only
npm run lint:eslint

# ESLint, then every test file
npm run lint

# Fix auto-fixable issues
npm run lint:eslint -- --fix
```

## 📱 Responsive Design

All pages are responsive using Tailwind breakpoints:

```tsx
<div className="flex flex-col md:flex-row gap-4">
  <div className="w-full md:w-1/2">...</div>
  <div className="w-full md:w-1/2">...</div>
</div>
```

## 🎯 Key Features

- **Dark mode enforced** - Consistent dark theme
- **Version-aware UI** - Adapts to VyOS 1.4 vs 1.5
- **Real-time updates** - Auto-refresh after mutations
- **Type-safe API calls** - Full TypeScript support
- **Modular components** - Reusable UI components
- **Responsive layout** - Works on all screen sizes

## 🔗 Related

- **Main README**: See `../README.md` for full project documentation
- **Backend README**: See `../backend/README.md` for API documentation
- **API Docs**: http://localhost:8000/docs (when running)

---

**Built with Next.js 16 and shadcn/ui**
