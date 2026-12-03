import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { WishlistProvider, useWishlist } from "../context/WishlistContext";
import type { Product, Wishlist, WishlistProduct } from "../types";

const sampleProduct: Product = {
  id: "prod-target",
  name: "Cold Pressed Sesame Oil",
  category: "Wood Pressed Oils",
  categorySlug: "wood-pressed-oils",
  brand: "Sriman",
  rating: 4.5,
  reviewCount: 4,
  description: "Pure sesame oil.",
  imageUrl: "https://example.com/oil.jpg",
  images: ["https://example.com/oil.jpg"],
  options: [{ unit: "ltr", unitSize: "1", mrp: 400, offerPrice: 360, stock: 10 }],
  tags: ["oil"],
  isActive: true,
};

const mockCollections: Wishlist[] = [
  {
    id: "col-monthly",
    userId: "user-1",
    title: "Monthly Pantry",
    description: "",
    createdAt: "2026-01-01T00:00:00Z",
  },
  {
    id: "col-snacks",
    userId: "user-1",
    title: "Evening Snacks",
    description: "",
    createdAt: "2026-01-02T00:00:00Z",
  },
  {
    id: "col-empty",
    userId: "user-1",
    title: "Empty List",
    description: "",
    createdAt: "2026-01-03T00:00:00Z",
  },
];

const mockWishlistItems: WishlistProduct[] = [
  {
    id: "item-1",
    wishlistId: "col-monthly",
    userId: "user-1",
    productId: "p1",
    optionIndex: 0,
    unit: "kg",
    unitSize: "1",
    name: "Ponni Rice",
    price: 90,
    mrp: 100,
    image: "",
    isActive: true,
  },
  {
    id: "item-2",
    wishlistId: "col-monthly",
    userId: "user-1",
    productId: "p2",
    optionIndex: 0,
    unit: "kg",
    unitSize: "1",
    name: "Toor Dal",
    price: 150,
    mrp: 170,
    image: "",
    isActive: true,
  },
  {
    id: "item-inactive",
    wishlistId: "col-monthly",
    userId: "user-1",
    productId: "p3",
    optionIndex: 0,
    unit: "g",
    unitSize: "500",
    name: "Inactive Item",
    price: 50,
    mrp: 60,
    image: "",
    isActive: false,
  },
  {
    id: "item-3",
    wishlistId: "col-snacks",
    userId: "user-1",
    productId: "p4",
    optionIndex: 0,
    unit: "g",
    unitSize: "250",
    name: "Roasted Peanut",
    price: 60,
    mrp: 75,
    image: "",
    isActive: true,
  },
];

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-1", isVIP: false },
    isLoading: false,
  }),
}));

vi.mock("../services/wishlistService", () => ({
  wishlistService: {
    getWishlistProducts: vi.fn(async () => mockWishlistItems),
    getWishlists: vi.fn(async () => mockCollections),
    saveProductToWishlistFolder: vi.fn(async () => undefined),
    createWishlist: vi.fn(),
    removeWishlistProduct: vi.fn(),
    renameWishlist: vi.fn(),
    deleteWishlist: vi.fn(),
    moveProductToCollection: vi.fn(),
    moveAllInStockToCart: vi.fn(),
  },
}));

function PickerTrigger() {
  const { toggleWishlist } = useWishlist();
  return (
    <button type="button" onClick={() => void toggleWishlist(sampleProduct, 0)}>
      Open collection picker
    </button>
  );
}

describe("Wishlist collection selection popup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the product count for each collection in the popup list", async () => {
    render(
      <WishlistProvider>
        <PickerTrigger />
      </WishlistProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open collection picker" }));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(await screen.findByText("Monthly Pantry")).toBeInTheDocument();
    expect(screen.getByText("- 2 products")).toBeInTheDocument();
    expect(screen.getByText("- 1 product")).toBeInTheDocument();
    expect(screen.getByText("- 0 products")).toBeInTheDocument();
    const saveButton = screen.getByRole("button", { name: "Save to Monthly Pantry" });
    expect(saveButton.querySelector("svg")).toBeInTheDocument();
    expect(saveButton).not.toHaveTextContent("save");
    expect(saveButton.className).not.toContain("rounded-full");
    expect(saveButton.className).not.toContain("border");
  });

  it("allows canceling collection creation without closing the popup", async () => {
    render(
      <WishlistProvider>
        <PickerTrigger />
      </WishlistProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open collection picker" }));
    const createTrigger = await screen.findByRole("button", { name: "Create collection" });
    fireEvent.click(createTrigger);

    const input = screen.getByLabelText("Collection name");
    fireEvent.change(input, { target: { value: "Festive Treats" } });

    const cancelCreateBtn = screen.getByRole("button", {
      name: "Cancel creating collection",
    });
    fireEvent.click(cancelCreateBtn);

    expect(screen.queryByLabelText("Collection name")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create collection" })).toBeInTheDocument();
  });
});
