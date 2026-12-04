document.addEventListener("DOMContentLoaded", () => {
  const filters = Array.from(document.querySelectorAll(".news-filter"));
  const cards = Array.from(document.querySelectorAll(".news-card"));
  const covers = Array.from(document.querySelectorAll(".news-card-cover"));
  const search = document.getElementById("newsSearch");
  const emptyState = document.getElementById("newsEmptyState");
  let activeCategory = "all";

  document.querySelectorAll(".news-card-cover img").forEach((image) => {
    image.addEventListener("error", () => {
      const card = image.closest(".news-card");
      const fallbackSource = image.dataset.fallbackSrc;
      if (fallbackSource) {
        image.dataset.fallbackSrc = "";
        image.src = fallbackSource;
        const storyCredit = card.querySelector(".news-story-photo-credit");
        const commonsCredit = card.querySelector(".news-commons-photo-credit");
        if (storyCredit) storyCredit.hidden = true;
        if (commonsCredit) commonsCredit.hidden = false;
        return;
      }

      image.hidden = true;
      const placeholder = image.parentElement.querySelector(".news-cover-placeholder");
      if (placeholder) placeholder.hidden = false;
      const photoCredit = card.querySelector(".news-card-photo-credit");
      if (photoCredit) photoCredit.hidden = true;
    });
  });

  covers.forEach((cover) => {
    cover.addEventListener("click", () => {
      const card = cover.closest(".news-card");
      const details = card.querySelector(".news-card-details");
      const revealed = cover.getAttribute("aria-expanded") !== "true";
      const label = cover.querySelector(".news-cover-label");
      const indicator = cover.querySelector(".news-cover-indicator");

      cover.setAttribute("aria-expanded", String(revealed));
      card.classList.toggle("is-revealed", revealed);
      details.hidden = !revealed;
      label.textContent = revealed ? "Hide story details" : "Preview story";
      indicator.textContent = revealed ? "−" : "＋";
    });
  });

  function updateNews() {
    const query = search.value.trim().toLocaleLowerCase();
    let visibleCount = 0;

    cards.forEach((card) => {
      const matchesCategory = activeCategory === "all"
        || card.dataset.category === activeCategory;
      const matchesSearch = !query || card.textContent.toLocaleLowerCase().includes(query);
      card.hidden = !(matchesCategory && matchesSearch);
      if (!card.hidden) visibleCount += 1;
    });

    emptyState.hidden = visibleCount > 0;
  }

  filters.forEach((filter) => {
    filter.addEventListener("click", () => {
      activeCategory = filter.dataset.category;
      filters.forEach((item) => {
        const isActive = item === filter;
        item.classList.toggle("is-active", isActive);
        item.setAttribute("aria-pressed", String(isActive));
      });
      updateNews();
    });
  });

  search.addEventListener("input", updateNews);
});
