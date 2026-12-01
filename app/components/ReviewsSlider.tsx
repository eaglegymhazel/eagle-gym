"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Quote, Star } from "lucide-react";
import styles from "./reviewsSlider.module.css";

const googleReviewsUrl = "https://share.google/1hcQGUOteA8Kj1RQg";

const reviews = [
  {
    quote:
      "My daughter has learned a lot and had loads of fun. I like that there is something for all kids regardless of ability.",
    author: "Katie K",
  },
  {
    quote:
      "Great place for the kids to focus their energy. Very pleased with the development of my wee one.",
    author: "Stephen Dock",
  },
  {
    quote:
      "The teacher, Hazel, is fantastic. My three year old loves going each week.",
    author: "Eleanor Rathod",
  },
  {
    quote: "Daughter loves it. Very well organised.",
    author: "Dave Findlay",
  },
  {
    quote:
      "Excellent gymnastics club. My daughter has been attending classes here for 2 years and loves it.",
    author: "Deborah Christie",
  },
  {
    quote: "Fantastic coaching and encouragement for young gymnasts.",
    author: "Carol McCord",
  },
];

export default function ReviewsSlider() {
  const track = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({
    start: true,
    end: false,
    index: 0,
  });
  useEffect(() => {
    const element = track.current;
    if (!element) return;
    const update = () => {
      const card = element.querySelector<HTMLElement>("article");
      const step = (card?.getBoundingClientRect().width ?? 1) + 20;
      const next = {
        start: element.scrollLeft < 2,
        end:
          element.scrollLeft + element.clientWidth >= element.scrollWidth - 2,
        index: Math.round(element.scrollLeft / step),
      };
      setPosition(current => current.start === next.start && current.end === next.end && current.index === next.index ? current : next);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    element.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", update);
    };
  }, []);
  function move(direction: number) {
    const element = track.current;
    if (!element) return;
    const step =
      (element.querySelector("article")?.getBoundingClientRect().width ??
        element.clientWidth) + 20;
    element.scrollBy({
      left: direction * step,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  return (
    <section className={styles.section} aria-labelledby="family-reviews-title">
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>
            <span />
            From our families
          </p>
          <h2 id="family-reviews-title">
            Little moments.
            <br />
            <span>Lasting confidence.</span>
          </h2>
          <p className={styles.intro}>
            Hear from the families who make Eagle their club.
          </p>
        </div>
        <div className={styles.controls} aria-label="Browse family reviews">
          <button
            type="button"
            onClick={() => move(-1)}
            disabled={position.start}
            aria-label="Previous review"
            aria-controls="family-reviews-track"
          >
            <ArrowLeft size={20} />
          </button>
          <button
            type="button"
            onClick={() => move(1)}
            disabled={position.end}
            aria-label="Next review"
            aria-controls="family-reviews-track"
          >
            <ArrowRight size={20} />
          </button>
        </div>
      </header>
      <div
        id="family-reviews-track"
        ref={track}
        className={styles.track}
        tabIndex={0}
        role="region"
        aria-label="Family reviews. Swipe or use the arrow buttons to browse."
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
            event.preventDefault();
            move(event.key === "ArrowRight" ? 1 : -1);
          }
        }}
      >
        {reviews.map((review, index) => (
          <article
            key={review.author}
            className={styles.card}
            aria-label={"Review " + (index + 1) + " of " + reviews.length}
          >
            <div className={styles.cardTop}>
              <span className={styles.stars} aria-label="5 out of 5 stars">
                {Array.from({ length: 5 }, (_, i) => (
                  <Star
                    size={15}
                    key={i}
                    fill="currentColor"
                    aria-hidden="true"
                  />
                ))}
              </span>
              <Quote
                className={styles.quoteIcon}
                size={34}
                aria-hidden="true"
              />
            </div>
            <blockquote>{review.quote}</blockquote>
            <div className={styles.author}>
              <span className={styles.avatar} aria-hidden="true">
                {review.author
                  .split(" ")
                  .map((word) => word[0])
                  .slice(0, 2)
                  .join("")}
              </span>
              <strong>{review.author}</strong>
            </div>
          </article>
        ))}
      </div>
      <footer className={styles.footer}>
        <p>
          <span className={styles.count}>
            {String(position.index + 1).padStart(2, "0")}
          </span>
          <span className={styles.slash}>/</span>
          {String(reviews.length).padStart(2, "0")}
          <span className={styles.swipeHint}>Swipe to explore</span>
        </p>
        <a href={googleReviewsUrl} target="_blank" rel="noopener noreferrer">
          Read more reviews <ArrowRight size={17} aria-hidden="true" />
          <span className={styles.srOnly}>(opens in a new tab)</span>
        </a>
      </footer>
    </section>
  );
}
