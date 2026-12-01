"use client";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Pause, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { useAuth } from "./auth/AuthProvider";
import styles from "./homeHero.module.css";
const photos = [
  "/brand/img1.JPG",
  "/brand/img18.JPG",
  "/brand/img17.webp",
  "/brand/img19.JPG",
];
export default function HomeHero() {
  const { user } = useAuth();
  const reduced = useReducedMotion();
  const [active, setActive] = useState(0),
    [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || reduced) return;
    const timer = setInterval(
      () => setActive((value) => (value + 1) % photos.length),
      6500,
    );
    return () => clearInterval(timer);
  }, [paused, reduced]);
  return (
    <section className={styles.hero} aria-labelledby="home-hero-title">
      <div className={styles.photos} aria-hidden="true">
        {photos.map((src, index) => (
          <div
            key={src}
            className={styles.photo}
            data-active={active === index}
          >
            <Image src={src} alt="" fill priority={index === 0} sizes="100vw" />
          </div>
        ))}
      </div>
      <div className={styles.overlay} aria-hidden="true" />
      <div className={styles.accent} aria-hidden="true" />
      <div className={styles.inner}>
        <div className={styles.copy}>
          <p className={styles.eyebrow}>
            <span />
            Gymnastics in Paisley
          </p>
          <h1 id="home-hero-title">
            Eagle Gymnastics<span>Academy</span>
          </h1>
          <p className={styles.description}>
            Build strength, confidence,
            <br className={styles.desktopBreak} /> and joy through movement.
          </p>
          <Link
            href={user?.email ? "/book" : "/login?redirect=/book"}
            className={styles.book}
          >
            Book now
            <span>
              <ArrowRight size={20} aria-hidden="true" />
            </span>
          </Link>
        </div>
      </div>
      <div className={styles.bottom}>
        <div className={styles.controls} aria-label="Banner photographs">
          {photos.map((_, index) => (
            <button
              key={index}
              type="button"
              className={styles.dot}
              aria-label={`Show photograph ${index + 1}`}
              aria-pressed={active === index}
              onClick={() => {
                setActive(index);
                setPaused(true);
              }}
            />
          ))}
          {!reduced && (
            <button
              type="button"
              className={styles.pause}
              aria-label={paused ? "Play slideshow" : "Pause slideshow"}
              onClick={() => setPaused((value) => !value)}
            >
              {paused ? <Play size={13} /> : <Pause size={13} />}
            </button>
          )}
        </div>
        <div className={styles.affiliations}>
          <Image
            src="/brand/NGA_logo.jpg"
            alt="National Gymnastics Association"
            width={708}
            height={679}
            unoptimized
          />
          <Image
            src="/brand/IGA_logo.jpg"
            alt="Independent Gymnastics Association"
            width={733}
            height={89}
            unoptimized
          />
        </div>
      </div>
    </section>
  );
}
