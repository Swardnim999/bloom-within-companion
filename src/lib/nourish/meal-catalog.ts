import type {
  CuisinePreference,
  DietaryPreference,
  MealNutrition,
  MealType,
} from "./nourish-store";

/**
 * Milestone N4 / N4.5: Curated Local Meal Candidate Model & Local Catalog
 *
 * Each candidate is statically defined with explicit dietary compatibility,
 * cuisine associations, structured ingredients list, preparation time,
 * and estimated per-serving nutritional metadata.
 *
 * NOTE ON NUTRITION VALUES:
 * All nutritional values (calories, protein, carbohydrates, fat, fiber) are
 * reasonable estimates calculated for standard single servings based on common
 * culinary preparations and assumed portions. Actual values will naturally vary
 * depending on specific ingredient brands, cooking techniques, and portion sizes.
 *
 * IMPORTANT DESIGN INVARIANTS:
 * - Nutrition metadata is purely informational.
 * - Nutrition is NEVER used as a hard safety constraint or scoring factor.
 * - Properties are never inferred dynamically or generated with external AI/APIs.
 */

export interface NourishMealCandidate {
  id: string;
  mealType: MealType;
  name: string;
  description: string;
  ingredients: string[];
  dietaryTypes: DietaryPreference[];
  cuisines: CuisinePreference[];
  preparationTimeMinutes: number;
  tags: string[];
  nutrition?: MealNutrition;
}

/**
 * Curated local candidate catalog for Nourish.
 *
 * Composition:
 * - 10 Breakfast candidates
 * - 10 Lunch candidates
 * - 8 Snack candidates
 * - 10 Dinner candidates
 * Total: 38 candidates across Indian, South Indian, North Indian, Continental, Asian, and Other.
 *
 * Every candidate includes complete, estimated per-serving nutrition metadata.
 */
export const NOURISH_MEAL_CATALOG: readonly NourishMealCandidate[] = Object.freeze([
  /* ─── BREAKFAST CANDIDATES (10) ─── */
  {
    id: "b-warm-oats-berries",
    mealType: "breakfast",
    name: "Warm Oats with Almond Milk & Berries",
    description:
      "Creamy warm oats simmered with almond milk, topped with fresh blueberries and chia seeds.",
    ingredients: ["Rolled oats", "Almond milk", "Blueberries", "Chia seeds", "Maple syrup"],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["continental"],
    preparationTimeMinutes: 10,
    tags: ["quick", "wholesome", "balanced", "fiber-rich"],
    nutrition: {
      calories: 310,
      proteinGrams: 9,
      carbohydratesGrams: 52,
      fatGrams: 7,
      fiberGrams: 8,
    },
  },
  {
    id: "b-classic-poha-peanuts",
    mealType: "breakfast",
    name: "Classic Poha with Roasted Peanuts",
    description:
      "Light flattened rice gently tempered with mustard seeds, turmeric, fresh curry leaves, and crunchy peanuts.",
    ingredients: [
      "Flattened rice",
      "Peanuts",
      "Onion",
      "Curry leaves",
      "Mustard seeds",
      "Turmeric",
      "Lemon juice",
    ],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["indian"],
    preparationTimeMinutes: 15,
    tags: ["quick", "wholesome", "comforting", "simple"],
    nutrition: {
      calories: 330,
      proteinGrams: 8,
      carbohydratesGrams: 50,
      fatGrams: 11,
      fiberGrams: 4,
    },
  },
  {
    id: "b-steamed-idli-sambar",
    mealType: "breakfast",
    name: "Steamed Idli with Coconut Chutney & Sambar",
    description:
      "Fluffy steamed rice-and-lentil cakes served with freshly grated coconut chutney and mild vegetable sambar.",
    ingredients: [
      "Fermented rice and lentil batter",
      "Coconut",
      "Toor dal",
      "Mustard seeds",
      "Curry leaves",
    ],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["south_indian"],
    preparationTimeMinutes: 20,
    tags: ["wholesome", "comforting", "balanced"],
    nutrition: {
      calories: 320,
      proteinGrams: 9,
      carbohydratesGrams: 54,
      fatGrams: 8,
      fiberGrams: 5,
    },
  },
  {
    id: "b-scrambled-eggs-toast",
    mealType: "breakfast",
    name: "Masala Scrambled Eggs with Multigrain Toast",
    description:
      "Soft eggs gently scrambled with diced onions, tomatoes, and mild spices, paired with toasted multigrain bread.",
    ingredients: [
      "Eggs",
      "Onion",
      "Tomato",
      "Green chilies",
      "Multigrain bread",
      "Butter",
      "Coriander",
    ],
    dietaryTypes: ["eggetarian", "non_vegetarian"],
    cuisines: ["indian"],
    preparationTimeMinutes: 12,
    tags: ["quick", "protein", "hearty"],
    nutrition: {
      calories: 340,
      proteinGrams: 18,
      carbohydratesGrams: 28,
      fatGrams: 17,
      fiberGrams: 4,
    },
  },
  {
    id: "b-avocado-poached-egg",
    mealType: "breakfast",
    name: "Avocado & Poached Egg Sourdough Toast",
    description:
      "Ripe crushed avocado on toasted rustic sourdough topped with a soft-poached egg and a drizzle of olive oil.",
    ingredients: ["Sourdough bread", "Avocado", "Egg", "Lemon juice", "Olive oil", "Black pepper"],
    dietaryTypes: ["eggetarian", "non_vegetarian"],
    cuisines: ["continental"],
    preparationTimeMinutes: 15,
    tags: ["quick", "fresh", "balanced", "protein"],
    nutrition: {
      calories: 360,
      proteinGrams: 14,
      carbohydratesGrams: 32,
      fatGrams: 20,
      fiberGrams: 6,
    },
  },
  {
    id: "b-paneer-bhurji-paratha",
    mealType: "breakfast",
    name: "Paneer Bhurji with Whole Wheat Paratha",
    description:
      "Crumbled cottage cheese sautéed with finely chopped onions, tomatoes, and cumin, served with warm whole wheat flatbread.",
    ingredients: ["Paneer", "Whole wheat flour", "Onion", "Tomato", "Cumin", "Coriander", "Ghee"],
    dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["north_indian", "indian"],
    preparationTimeMinutes: 20,
    tags: ["hearty", "wholesome", "protein"],
    nutrition: {
      calories: 440,
      proteinGrams: 20,
      carbohydratesGrams: 38,
      fatGrams: 23,
      fiberGrams: 5,
    },
  },
  {
    id: "b-veggie-upma-cashews",
    mealType: "breakfast",
    name: "Vegetable Upma with Roasted Cashews",
    description:
      "Roasted semolina cooked with finely diced carrots, green peas, ginger, and golden cashews in gentle spices.",
    ingredients: [
      "Semolina",
      "Cashews",
      "Carrots",
      "Green peas",
      "Mustard seeds",
      "Ginger",
      "Curry leaves",
    ],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["south_indian"],
    preparationTimeMinutes: 15,
    tags: ["quick", "wholesome", "comforting"],
    nutrition: {
      calories: 290,
      proteinGrams: 7,
      carbohydratesGrams: 44,
      fatGrams: 10,
      fiberGrams: 4,
    },
  },
  {
    id: "b-cinnamon-chia-porridge",
    mealType: "breakfast",
    name: "Warm Cinnamon Chia Porridge",
    description:
      "Soothing oat porridge enriched with chia seeds, warm Ceylon cinnamon, sliced bananas, and toasted walnuts.",
    ingredients: ["Rolled oats", "Oat milk", "Chia seeds", "Cinnamon", "Walnuts", "Banana"],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["other", "continental"],
    preparationTimeMinutes: 8,
    tags: ["quick", "fiber-rich", "comforting", "nourishing"],
    nutrition: {
      calories: 320,
      proteinGrams: 8,
      carbohydratesGrams: 48,
      fatGrams: 11,
      fiberGrams: 9,
    },
  },
  {
    id: "b-tofu-mushroom-scramble",
    mealType: "breakfast",
    name: "Silken Tofu & Mushroom Scramble on Toast",
    description:
      "Crumbled silken tofu and sautéed button mushrooms seasoned with tamari and sesame oil, served on sourdough.",
    ingredients: [
      "Silken tofu",
      "Button mushrooms",
      "Soy sauce",
      "Sesame oil",
      "Sourdough bread",
      "Spring onion",
    ],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["asian"],
    preparationTimeMinutes: 15,
    tags: ["quick", "plant-powered", "balanced"],
    nutrition: {
      calories: 280,
      proteinGrams: 15,
      carbohydratesGrams: 34,
      fatGrams: 9,
      fiberGrams: 4,
    },
  },
  {
    id: "b-moong-dal-cheela",
    mealType: "breakfast",
    name: "Moong Dal Cheela with Mint Chutney",
    description:
      "Savory golden pancakes made of soaked yellow lentils, flavored with fresh ginger and served with cooling mint chutney.",
    ingredients: [
      "Yellow moong dal",
      "Ginger",
      "Coriander",
      "Mint",
      "Green chilies",
      "Cumin seeds",
    ],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["north_indian", "indian"],
    preparationTimeMinutes: 18,
    tags: ["wholesome", "protein", "nourishing"],
    nutrition: {
      calories: 290,
      proteinGrams: 15,
      carbohydratesGrams: 42,
      fatGrams: 7,
      fiberGrams: 6,
    },
  },

  /* ─── LUNCH CANDIDATES (10) ─── */
  {
    id: "l-palak-paneer-jeera-rice",
    mealType: "lunch",
    name: "Palak Paneer with Jeera Rice",
    description:
      "Tender cubes of fresh paneer simmered in a spiced spinach gravy, paired with fragrant cumin-infused basmati rice.",
    ingredients: ["Paneer", "Spinach", "Basmati rice", "Cumin seeds", "Garlic", "Ginger", "Ghee"],
    dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["north_indian", "indian"],
    preparationTimeMinutes: 30,
    tags: ["wholesome", "balanced", "protein", "comforting"],
    nutrition: {
      calories: 480,
      proteinGrams: 19,
      carbohydratesGrams: 56,
      fatGrams: 20,
      fiberGrams: 6,
    },
  },
  {
    id: "l-rainbow-quinoa-bowl",
    mealType: "lunch",
    name: "Rainbow Quinoa Nourish Bowl",
    description:
      "Fluffy quinoa topped with roasted sweet potatoes, spiced chickpeas, creamy avocado, baby spinach, and lemon tahini.",
    ingredients: [
      "Quinoa",
      "Sweet potato",
      "Chickpeas",
      "Avocado",
      "Tahini",
      "Lemon juice",
      "Baby spinach",
    ],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["continental"],
    preparationTimeMinutes: 25,
    tags: ["fresh", "plant-powered", "balanced", "nourishing"],
    nutrition: {
      calories: 420,
      proteinGrams: 13,
      carbohydratesGrams: 60,
      fatGrams: 15,
      fiberGrams: 11,
    },
  },
  {
    id: "l-sambar-rice-papadam",
    mealType: "lunch",
    name: "South Indian Sambar Rice with Roasted Papadam",
    description:
      "Comforting one-pot rice and toor dal simmered with drumsticks, shallots, tamarind, and aromatic sambar spices.",
    ingredients: [
      "Rice",
      "Toor dal",
      "Drumsticks",
      "Shallots",
      "Tamarind",
      "Sambar powder",
      "Curry leaves",
    ],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["south_indian"],
    preparationTimeMinutes: 25,
    tags: ["comforting", "wholesome", "nourishing"],
    nutrition: {
      calories: 410,
      proteinGrams: 14,
      carbohydratesGrams: 72,
      fatGrams: 7,
      fiberGrams: 8,
    },
  },
  {
    id: "l-teriyaki-tofu-brown-rice",
    mealType: "lunch",
    name: "Tofu & Edamame Teriyaki Brown Rice Bowl",
    description:
      "Crispy pan-seared firm tofu and steamed edamame over wholesome brown rice with tender broccoli florets and sesame.",
    ingredients: [
      "Brown rice",
      "Firm tofu",
      "Edamame",
      "Broccoli",
      "Soy sauce",
      "Sesame seeds",
      "Ginger",
    ],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["asian"],
    preparationTimeMinutes: 20,
    tags: ["plant-powered", "protein", "balanced"],
    nutrition: {
      calories: 440,
      proteinGrams: 22,
      carbohydratesGrams: 58,
      fatGrams: 13,
      fiberGrams: 8,
    },
  },
  {
    id: "l-hummus-veggie-wrap",
    mealType: "lunch",
    name: "Mediterranean Hummus & Grilled Veggie Wrap",
    description:
      "Warm whole wheat flatbread generously spread with chickpea hummus and filled with grilled zucchini, bell peppers, and cucumbers.",
    ingredients: [
      "Whole wheat flatbread",
      "Chickpeas",
      "Tahini",
      "Zucchini",
      "Bell pepper",
      "Cucumber",
      "Olive oil",
    ],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["continental"],
    preparationTimeMinutes: 15,
    tags: ["quick", "fresh", "plant-powered"],
    nutrition: {
      calories: 380,
      proteinGrams: 12,
      carbohydratesGrams: 52,
      fatGrams: 14,
      fiberGrams: 9,
    },
  },
  {
    id: "l-rajma-masala-brown-rice",
    mealType: "lunch",
    name: "Rajma Masala with Steamed Brown Rice",
    description:
      "Hearty red kidney beans simmered slowly in a rich tomato, onion, and ginger gravy, served with steamed brown rice.",
    ingredients: [
      "Red kidney beans",
      "Brown rice",
      "Tomato",
      "Onion",
      "Ginger",
      "Garam masala",
      "Coriander",
    ],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["north_indian", "indian"],
    preparationTimeMinutes: 35,
    tags: ["hearty", "nourishing", "protein", "fiber-rich"],
    nutrition: {
      calories: 460,
      proteinGrams: 17,
      carbohydratesGrams: 76,
      fatGrams: 9,
      fiberGrams: 13,
    },
  },
  {
    id: "l-lemon-herb-grilled-chicken",
    mealType: "lunch",
    name: "Lemon Herb Grilled Chicken with Roasted Veggies",
    description:
      "Juicy grilled chicken breast marinated in fresh rosemary, garlic, and lemon, served with roasted baby potatoes and asparagus.",
    ingredients: [
      "Chicken breast",
      "Olive oil",
      "Lemon juice",
      "Rosemary",
      "Baby potatoes",
      "Asparagus",
      "Garlic",
    ],
    dietaryTypes: ["non_vegetarian"],
    cuisines: ["continental"],
    preparationTimeMinutes: 25,
    tags: ["protein", "substantial", "balanced"],
    nutrition: {
      calories: 410,
      proteinGrams: 38,
      carbohydratesGrams: 28,
      fatGrams: 16,
      fiberGrams: 5,
    },
  },
  {
    id: "l-rice-noodles-tofu-bok-choy",
    mealType: "lunch",
    name: "Stir-Fried Rice Noodles with Tofu & Bok Choy",
    description:
      "Tender flat rice noodles wok-tossed with pan-fried tofu cubes, tender crisp baby bok choy, garlic, and toasted sesame oil.",
    ingredients: ["Rice noodles", "Firm tofu", "Bok choy", "Soy sauce", "Garlic", "Sesame oil"],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["asian"],
    preparationTimeMinutes: 20,
    tags: ["wholesome", "fresh", "balanced"],
    nutrition: {
      calories: 390,
      proteinGrams: 15,
      carbohydratesGrams: 56,
      fatGrams: 12,
      fiberGrams: 4,
    },
  },
  {
    id: "l-curd-rice-pomegranate",
    mealType: "lunch",
    name: "Curd Rice with Pomegranate & Mustard Tadka",
    description:
      "Soothing mashed rice blended with creamy fresh yogurt, tempered with crackling mustard seeds, curry leaves, and ruby pomegranate.",
    ingredients: ["Rice", "Yogurt", "Pomegranate seeds", "Mustard seeds", "Ginger", "Curry leaves"],
    dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["south_indian"],
    preparationTimeMinutes: 12,
    tags: ["quick", "comforting", "simple", "nourishing"],
    nutrition: {
      calories: 340,
      proteinGrams: 9,
      carbohydratesGrams: 52,
      fatGrams: 11,
      fiberGrams: 3,
    },
  },
  {
    id: "l-boiled-egg-avocado-salad",
    mealType: "lunch",
    name: "Boiled Egg & Avocado Salad with Lime Vinaigrette",
    description:
      "Fresh mixed greens tossed with hard-boiled egg quarters, creamy avocado chunks, cherry tomatoes, and light lime dressing.",
    ingredients: [
      "Boiled eggs",
      "Avocado",
      "Mixed greens",
      "Cherry tomatoes",
      "Lime juice",
      "Olive oil",
    ],
    dietaryTypes: ["eggetarian", "non_vegetarian"],
    cuisines: ["continental"],
    preparationTimeMinutes: 15,
    tags: ["quick", "protein", "fresh", "balanced"],
    nutrition: {
      calories: 360,
      proteinGrams: 16,
      carbohydratesGrams: 14,
      fatGrams: 27,
      fiberGrams: 6,
    },
  },

  /* ─── SNACK CANDIDATES (8) ─── */
  {
    id: "s-roasted-makhana-turmeric",
    mealType: "snack",
    name: "Roasted Makhana with Turmeric & Rock Salt",
    description:
      "Crunchy popped lotus seeds toasted in a touch of ghee, seasoned with golden turmeric and Himalayan pink rock salt.",
    ingredients: ["Fox nuts", "Ghee", "Turmeric", "Rock salt", "Black pepper"],
    dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["indian"],
    preparationTimeMinutes: 7,
    tags: ["quick", "simple", "wholesome"],
    nutrition: {
      calories: 160,
      proteinGrams: 4,
      carbohydratesGrams: 24,
      fatGrams: 5,
      fiberGrams: 3,
    },
  },
  {
    id: "s-apple-slices-peanut-butter",
    mealType: "snack",
    name: "Apple Slices with Natural Peanut Butter",
    description:
      "Crisp and juicy sweet apple wedges served alongside creamy, unsweetened natural peanut butter.",
    ingredients: ["Apple", "Peanut butter"],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["continental", "other"],
    preparationTimeMinutes: 5,
    tags: ["quick", "simple", "energy"],
    nutrition: {
      calories: 200,
      proteinGrams: 6,
      carbohydratesGrams: 24,
      fatGrams: 10,
      fiberGrams: 4,
    },
  },
  {
    id: "s-steamed-edamame-sea-salt",
    mealType: "snack",
    name: "Steamed Edamame with Sea Salt & Sesame",
    description:
      "Warm, plump young green soybeans steamed in their pods and sprinkled with coarse sea salt and toasted sesame seeds.",
    ingredients: ["Edamame", "Sea salt", "Sesame seeds"],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["asian"],
    preparationTimeMinutes: 8,
    tags: ["quick", "protein", "simple"],
    nutrition: {
      calories: 170,
      proteinGrams: 14,
      carbohydratesGrams: 12,
      fatGrams: 7,
      fiberGrams: 6,
    },
  },
  {
    id: "s-spiced-roasted-chickpeas",
    mealType: "snack",
    name: "Spiced Roasted Chickpeas",
    description:
      "Oven-roasted crunchy chickpeas tossed with extra virgin olive oil, cumin, smoked paprika, and a touch of chaat masala.",
    ingredients: ["Chickpeas", "Olive oil", "Cumin", "Paprika", "Chaat masala"],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["indian", "continental"],
    preparationTimeMinutes: 20,
    tags: ["protein", "fiber-rich", "wholesome"],
    nutrition: {
      calories: 190,
      proteinGrams: 9,
      carbohydratesGrams: 27,
      fatGrams: 5,
      fiberGrams: 7,
    },
  },
  {
    id: "s-greek-yogurt-berries-walnuts",
    mealType: "snack",
    name: "Greek Yogurt with Blueberries & Walnuts",
    description:
      "Thick strained Greek yogurt topped with a handful of fresh blueberries, crushed walnuts, and a gentle drizzle of honey.",
    ingredients: ["Greek yogurt", "Blueberries", "Walnuts", "Honey"],
    dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["continental"],
    preparationTimeMinutes: 5,
    tags: ["quick", "protein", "nourishing"],
    nutrition: {
      calories: 220,
      proteinGrams: 15,
      carbohydratesGrams: 18,
      fatGrams: 10,
      fiberGrams: 2,
    },
  },
  {
    id: "s-cucumber-carrot-hummus",
    mealType: "snack",
    name: "Chilled Cucumber & Carrot Sticks with Hummus",
    description:
      "Crisp cold cucumber batons and sweet carrot sticks served with a creamy dip of homemade garlic-sesame hummus.",
    ingredients: ["Cucumber", "Carrots", "Chickpeas", "Tahini", "Lemon juice"],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["continental"],
    preparationTimeMinutes: 7,
    tags: ["quick", "fresh", "simple"],
    nutrition: {
      calories: 150,
      proteinGrams: 5,
      carbohydratesGrams: 18,
      fatGrams: 7,
      fiberGrams: 5,
    },
  },
  {
    id: "s-boiled-egg-sea-salt",
    mealType: "snack",
    name: "Boiled Egg with Cracked Black Pepper",
    description:
      "A farm-fresh hard-boiled egg seasoned simply with cracked tellicherry black pepper and sea salt flakes.",
    ingredients: ["Egg", "Black pepper", "Sea salt"],
    dietaryTypes: ["eggetarian", "non_vegetarian"],
    cuisines: ["other"],
    preparationTimeMinutes: 10,
    tags: ["quick", "protein", "simple"],
    nutrition: {
      calories: 80,
      proteinGrams: 7,
      carbohydratesGrams: 1,
      fatGrams: 5,
      fiberGrams: 0,
    },
  },
  {
    id: "s-coconut-water-roasted-seeds",
    mealType: "snack",
    name: "Coconut Water & Mixed Roasted Seeds",
    description:
      "Pure refreshing tender coconut water served with a small bowl of lightly toasted pumpkin and sunflower seeds.",
    ingredients: ["Coconut water", "Pumpkin seeds", "Sunflower seeds"],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["other"],
    preparationTimeMinutes: 3,
    tags: ["quick", "refreshing", "simple", "nourishing"],
    nutrition: {
      calories: 160,
      proteinGrams: 5,
      carbohydratesGrams: 14,
      fatGrams: 10,
      fiberGrams: 3,
    },
  },

  /* ─── DINNER CANDIDATES (10) ─── */
  {
    id: "d-moong-dal-khichdi-ghee",
    mealType: "dinner",
    name: "Comforting Moong Dal Khichdi with Ghee",
    description:
      "Gentle one-pot porridge of yellow moong lentils and rice simmered with ginger, cumin seeds, turmeric, and pure cow's ghee.",
    ingredients: ["Yellow moong dal", "Rice", "Ghee", "Cumin seeds", "Turmeric", "Ginger"],
    dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["indian"],
    preparationTimeMinutes: 25,
    tags: ["comforting", "wholesome", "nourishing", "simple"],
    nutrition: {
      calories: 390,
      proteinGrams: 14,
      carbohydratesGrams: 62,
      fatGrams: 10,
      fiberGrams: 7,
    },
  },
  {
    id: "d-paneer-tikka-roti",
    mealType: "dinner",
    name: "Paneer Tikka Masala with Whole Wheat Roti",
    description:
      "Marinated roasted cottage cheese cubes simmered in a spiced tomato gravy, served with soft puffed whole wheat rotis.",
    ingredients: [
      "Paneer",
      "Whole wheat flour",
      "Tomato",
      "Yogurt",
      "Ginger",
      "Garlic",
      "Kasuri methi",
    ],
    dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["north_indian", "indian"],
    preparationTimeMinutes: 35,
    tags: ["hearty", "protein", "comforting"],
    nutrition: {
      calories: 470,
      proteinGrams: 21,
      carbohydratesGrams: 48,
      fatGrams: 22,
      fiberGrams: 7,
    },
  },
  {
    id: "d-miso-tofu-soba-soup",
    mealType: "dinner",
    name: "Warm Miso Soup with Tofu & Soba Noodles",
    description:
      "Soothing traditional broth flavored with fermented soybean miso, silken tofu, buckwheat soba noodles, and scallions.",
    ingredients: ["Miso paste", "Silken tofu", "Buckwheat", "Spring onion", "Sesame oil"],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["asian"],
    preparationTimeMinutes: 15,
    tags: ["quick", "comforting", "nourishing"],
    nutrition: {
      calories: 330,
      proteinGrams: 16,
      carbohydratesGrams: 52,
      fatGrams: 6,
      fiberGrams: 5,
    },
  },
  {
    id: "d-lentil-shepherds-pie",
    mealType: "dinner",
    name: "Lentil & Vegetable Shepherd's Pie",
    description:
      "Savory brown lentils, sweet carrots, and tender green peas simmered with rosemary, topped with golden mashed potatoes.",
    ingredients: [
      "Brown lentils",
      "Potatoes",
      "Carrots",
      "Green peas",
      "Garlic",
      "Rosemary",
      "Olive oil",
    ],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["continental"],
    preparationTimeMinutes: 40,
    tags: ["hearty", "comforting", "substantial"],
    nutrition: {
      calories: 380,
      proteinGrams: 16,
      carbohydratesGrams: 58,
      fatGrams: 9,
      fiberGrams: 11,
    },
  },
  {
    id: "d-bisi-bele-bath-raita",
    mealType: "dinner",
    name: "South Indian Bisi Bele Bath with Raita",
    description:
      "Traditional spicy Karnataka hot-lentil rice cooked with vegetables and aromatic spices, accompanied by cooling onion raita.",
    ingredients: ["Rice", "Toor dal", "Mixed vegetables", "Yogurt", "Curry leaves", "Ghee"],
    dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["south_indian"],
    preparationTimeMinutes: 30,
    tags: ["comforting", "wholesome", "nourishing"],
    nutrition: {
      calories: 430,
      proteinGrams: 15,
      carbohydratesGrams: 68,
      fatGrams: 11,
      fiberGrams: 9,
    },
  },
  {
    id: "d-grilled-salmon-asparagus",
    mealType: "dinner",
    name: "Grilled Salmon with Steamed Asparagus & Garlic Mash",
    description:
      "Pan-grilled wild salmon fillet with crispy skin, served alongside tender steamed asparagus spears and rustic garlic mashed potatoes.",
    ingredients: ["Salmon fillet", "Potatoes", "Asparagus", "Garlic", "Olive oil", "Lemon juice"],
    dietaryTypes: ["non_vegetarian"],
    cuisines: ["continental"],
    preparationTimeMinutes: 25,
    tags: ["protein", "substantial", "wholesome"],
    nutrition: {
      calories: 460,
      proteinGrams: 36,
      carbohydratesGrams: 26,
      fatGrams: 23,
      fiberGrams: 4,
    },
  },
  {
    id: "d-vegetable-pad-thai-peanuts",
    mealType: "dinner",
    name: "Vegetable Pad Thai with Crushed Peanuts",
    description:
      "Stir-fried flat rice noodles with firm tofu, crunchy bean sprouts, and fresh lime, garnished with toasted crushed peanuts.",
    ingredients: [
      "Rice noodles",
      "Firm tofu",
      "Bean sprouts",
      "Peanuts",
      "Soy sauce",
      "Lime juice",
    ],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["asian"],
    preparationTimeMinutes: 25,
    tags: ["balanced", "fresh", "wholesome"],
    nutrition: {
      calories: 440,
      proteinGrams: 14,
      carbohydratesGrams: 62,
      fatGrams: 16,
      fiberGrams: 5,
    },
  },
  {
    id: "d-coconut-veggie-curry-rice",
    mealType: "dinner",
    name: "Creamy Coconut Veggie Curry with Jasmine Rice",
    description:
      "Velvety coconut milk curry infused with lemongrass, fresh ginger, broccoli, carrots, and tofu over fragrant jasmine rice.",
    ingredients: ["Coconut milk", "Jasmine rice", "Broccoli", "Carrots", "Firm tofu", "Ginger"],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["asian"],
    preparationTimeMinutes: 30,
    tags: ["comforting", "wholesome", "plant-powered"],
    nutrition: {
      calories: 420,
      proteinGrams: 12,
      carbohydratesGrams: 56,
      fatGrams: 17,
      fiberGrams: 6,
    },
  },
  {
    id: "d-egg-curry-basmati-rice",
    mealType: "dinner",
    name: "Egg Curry with Steamed Basmati Rice",
    description:
      "Pan-blistered hard boiled eggs simmered in a spiced tomato, onion, turmeric, and cumin gravy with fluffy basmati rice.",
    ingredients: [
      "Boiled eggs",
      "Basmati rice",
      "Onion",
      "Tomato",
      "Cumin seeds",
      "Turmeric",
      "Garam masala",
    ],
    dietaryTypes: ["eggetarian", "non_vegetarian"],
    cuisines: ["indian"],
    preparationTimeMinutes: 25,
    tags: ["protein", "comforting", "wholesome"],
    nutrition: {
      calories: 420,
      proteinGrams: 18,
      carbohydratesGrams: 54,
      fatGrams: 15,
      fiberGrams: 4,
    },
  },
  {
    id: "d-minestrone-garlic-bread",
    mealType: "dinner",
    name: "Minestrone Vegetable Soup with Garlic Bread",
    description:
      "Hearty Italian vegetable and cannellini bean soup in a rich tomato-herb broth, served with warm crusty garlic sourdough.",
    ingredients: [
      "Tomato",
      "Cannellini beans",
      "Zucchini",
      "Carrots",
      "Sourdough bread",
      "Garlic",
      "Olive oil",
    ],
    dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["continental"],
    preparationTimeMinutes: 30,
    tags: ["comforting", "wholesome", "nourishing"],
    nutrition: {
      calories: 360,
      proteinGrams: 13,
      carbohydratesGrams: 56,
      fatGrams: 9,
      fiberGrams: 9,
    },
  },
]);
