# UI and UX guidelines

Use a light palette with white surfaces, neutral borders, navy text and teal actions. Start with Inter and a 4 px spacing base. Use 8–12 px corner radii, compact rows and subtle elevation. Use Lucide icons with descriptive labels for ambiguous actions. Verify text, status indicators and focus contrast.

Build the Phase 1 preview with AppSidebar, AppHeader, PageHeader, Breadcrumbs, PrimaryButton, SecondaryButton, DataTable, SearchInput, FilterDropdown, StatusBadge, FormField, SelectField, DatePicker, ConfirmationDialog, DetailDrawer, EmptyState, LoadingSkeleton, ErrorState, ToastNotifications and Pagination. Demonstrate keyboard navigation, visible focus and interactive states.

Use a consistent header and page title. Keep platform and hospital navigation separate. Display the selected hospital in the workspace header. On small screens, use a keyboard-accessible navigation drawer and preserve meaningful table headers and row actions. Manage focus on dialogs, drawers and page transitions. Communicate status in text as well as color.

Use React Hook Form with shared Zod schemas. Preserve values on recoverable errors and link field messages to inputs. Use bounded server-side tables with search, filters and pagination. Make active filters and filtered empty states clear. Route date and money formatting through the hospital time zone and currency configuration.

Confirm consequential actions such as suspension, finalization, refunds and stock adjustments. Show success after server confirmation. Use consistent loading, retry and empty patterns. Avoid storing session tokens or sensitive query results in browser persistence. Print only authorized fields and support accessible printable prescriptions, reports and receipts.

Use the page inventory in [product requirements](PRODUCT_REQUIREMENTS.md) to route implementation. Review component states and keyboard workflows at desktop, tablet and mobile sizes before closing the design-system phase.

## Implementation reference

The preview is available at `/design-system`. Layout components live in `apps/web/src/components/layout`. Buttons, fields, table, pagination, feedback and overlays live in `apps/web/src/components/ui`. Dialogs use Radix focus management, and native select and date controls retain browser keyboard behavior. DataTable accepts a TanStack table instance. Use secondary columns for information that remains available in a detail view at narrow widths.
