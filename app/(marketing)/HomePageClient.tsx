"use client";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, Sparkles } from "lucide-react";
import ReviewsSlider from "../components/ReviewsSlider";
import { useAuth } from "../components/auth/AuthProvider";
import styles from "./home.module.css";
const programmes = [
  {
    title: "Find their feet. Grow their confidence.",
    label: "Recreational gymnastics",
    copy: "Fun, structured classes where children can learn at their own pace, build skills and enjoy being active.",
    href: "/timetable",
    action: "Explore our classes",
    image: "/brand/test3.png",
  },
  {
    title: "A little ambition. A world of possibility.",
    label: "Competition gymnastics",
    copy: "An invitation-only pathway to develop skills on floor, vault, bars and beam, with support from our coaching team.",
    href: "/team",
    action: "Meet the coaching team",
    image: "/brand/vid1.png",
  },
  {
    title: "A birthday with a little more bounce.",
    label: "Birthday parties",
    copy: "Celebrate with movement, games and time together in our gym. Saturday parties run from 3:00 to 4:30 pm.",
    href: "/birthday-party",
    action: "Plan their party",
    image: "/birthdays/birthday3.png",
  },
  {
    title: "Life at Eagle.",
    label: "News & events",
    copy: "Club updates, competition moments and the latest from our gymnastics community.",
    href: "/news",
    action: "Catch up with the club",
    image: "/brand/img18.JPG",
  },
];
export default function HomePageClient() {
  const { user } = useAuth();
  const bookingHref = user?.email ? "/book" : "/login?redirect=/book";
  return (
    <div className={styles.home}>
      <section className={styles.hero} aria-labelledby="home-title">
        <div className={styles.heroCopy}>
          <p className={styles.eyebrow}>
            Eagle Gymnastics Academy &middot; Paisley
          </p>
          <h1 id="home-title">
            Small steps.
            <br />
            Big <span>possibilities.</span>
          </h1>
          <p className={styles.heroDescription}>
            A place to find confidence, build friendships and discover the joy
            of gymnastics.
          </p>
          <div className={styles.heroActions}>
            <Link className={styles.primary} href={bookingHref}>
              Find a class <ArrowRight size={18} />
            </Link>
            <Link className={styles.textLink} href="/timetable">
              See the timetable <ArrowRight size={16} />
            </Link>
          </div>
          <div className={styles.heroNotes}>
            <span>
              <Check size={16} /> Recreational & competition
            </span>
            <span>
              <Check size={16} /> A welcoming club community
            </span>
          </div>
        </div>
        <div className={styles.heroImage}>
          <Image
            src="/brand/img1.JPG"
            alt="Eagle gymnasts celebrating together in the gym"
            fill
            priority
            sizes="(max-width: 800px) 100vw, 52vw"
          />
          <div className={styles.imageCaption}>
            <Sparkles size={20} />
            <span>
              A little courage.
              <br />
              <strong>A lot to be proud of.</strong>
            </span>
          </div>
        </div>
      </section>
      <section className={styles.introduction}>
        <p className={styles.eyebrow}>Room to learn. Space to grow.</p>
        <h2>
          More than a class.
          <br />A place to belong.
        </h2>
        <p>
          From their first jump to their next challenge, we help children build
          coordination, confidence and a lifelong love of movement.
        </p>
      </section>
      <section
        className={styles.programmes}
        aria-label="Explore Eagle Gymnastics"
      >
        {programmes.map((item, i) => (
          <article className={styles.programme} key={item.label}>
            <div className={styles.programmeImage}>
              <Image
                src={item.image}
                alt={item.label}
                fill
                sizes="(max-width: 700px) 100vw, 50vw"
                style={{ objectPosition: i === 0 ? "center top" : "center" }}
              />
            </div>
            <div className={styles.programmeCopy}>
              <p className={styles.eyebrow}>{item.label}</p>
              <h2>{item.title}</h2>
              <p>{item.copy}</p>
              <Link href={item.href} className={styles.textLink}>
                {item.action}
                <ArrowRight size={18} />
              </Link>
            </div>
          </article>
        ))}
      </section>
      <section className={styles.reviews}>
        <ReviewsSlider />
      </section>
      <section className={styles.join}>
        <div>
          <p className={styles.eyebrow}>Their next chapter starts here</p>
          <h2>Ready to join the fun?</h2>
          <p>Explore our classes and find their place at Eagle.</p>
        </div>
        <div className={styles.joinActions}>
          <Link href={bookingHref} className={styles.primary}>
            Book a class <ArrowRight size={18} />
          </Link>
          <Link href="/contact">Have a question? Get in touch</Link>
        </div>
      </section>
    </div>
  );
}
