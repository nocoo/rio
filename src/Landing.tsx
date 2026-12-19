import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Check,
  Feather,
  LockKeyhole,
  Mic,
  ShieldCheck,
} from "lucide-react";
import type { CSSProperties } from "react";

import { Brand } from "./Brand";
import "./landing.css";

export function Landing() {
  return (
    <div className="landing">
      <a className="landing-skip" href="#experience">
        Skip to the experience
      </a>
      <section className="landing-hero" aria-labelledby="landing-title">
        <picture className="landing-hero-art">
          <source media="(max-width: 640px)" srcSet="/images/rainforest-mobile.webp" />
          <img
            src="/images/rainforest-river.webp"
            width="1536"
            height="1024"
            alt=""
            fetchPriority="high"
          />
        </picture>
        <div className="landing-hero-shade" />
        <header className="landing-header landing-width">
          <a className="brand-button" href="/" aria-label="Rio home">
            <Brand />
          </a>
          <nav className="landing-nav" aria-label="Main navigation">
            <a href="#experience">The experience</a>
            <a href="#your-rio">Make it yours</a>
          </nav>
          <a className="landing-login" href="/app">
            Sign in <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </header>
        <div className="landing-hero-content landing-width">
          <div className="landing-intro">
            <p className="landing-eyebrow">
              <span /> A natural voice for your agents
            </p>
            <h1 id="landing-title">
              Let your
              <br />
              ideas <em>flow.</em>
            </h1>
            <p className="landing-description">
              A thought, a question, a spark of something.
              <br />
              Talk naturally with your own AI agents.
              <br />
              Rio makes room for the conversation.
            </p>
            <a className="landing-cta" href="/app">
              <span className="landing-cta-icon">
                <Mic size={20} strokeWidth={1.6} aria-hidden="true" />
              </span>
              Let’s talk
              <ArrowUpRight size={20} strokeWidth={1.5} aria-hidden="true" />
            </a>
            <p className="landing-signin-note">
              <LockKeyhole size={12} aria-hidden="true" /> Sign in to your own space
            </p>
          </div>
          <div className="landing-river-note" aria-hidden="true">
            <AudioLines size={27} strokeWidth={1} />
            <span>
              Less screen.
              <br />
              More possibility.
            </span>
          </div>
        </div>
        <div className="landing-hero-footer landing-width">
          <span>
            <Feather size={15} strokeWidth={1.4} aria-hidden="true" /> A little closer to natural.
          </span>
          <a href="#experience">
            Meet Rio <ArrowDown size={16} aria-hidden="true" />
          </a>
        </div>
      </section>

      <main id="experience" className="landing-experience">
        <div className="landing-width">
          <div className="landing-section-note">
            <span>Space to speak. Room to think.</span>
            <span>On your phone. At your desk. In your rhythm.</span>
          </div>
          <div className="landing-experience-grid">
            <figure
              className="landing-conversation"
              aria-label="Illustration of a Rio voice conversation"
            >
              <img
                className="landing-water-art"
                src="/images/water-light.webp"
                width="800"
                height="1200"
                alt="Sunlight tracing ripples across a rainforest pool"
                loading="lazy"
                decoding="async"
              />
              <div className="landing-conversation-shade" />
              <figcaption>
                <span className="landing-preview-dot" /> A glimpse of Rio{" "}
                <span>Conversation preview</span>
              </figcaption>
              <div className="landing-preview-copy">
                <span>YOU & YOUR AGENT</span>
                <p>
                  “Help me find
                  <br />a little <em>clarity.</em>”
                </p>
                <p className="landing-preview-answer">Let’s think it through.</p>
              </div>
              <div className="landing-preview-wave" aria-hidden="true">
                {[
                  { id: "w0", height: 8, delay: 0 },
                  { id: "w1", height: 17, delay: -0.14 },
                  { id: "w2", height: 26, delay: -0.28 },
                  { id: "w3", height: 14, delay: -0.42 },
                  { id: "w4", height: 32, delay: -0.56 },
                  { id: "w5", height: 22, delay: -0.7 },
                  { id: "w6", height: 36, delay: -0.84 },
                  { id: "w7", height: 19, delay: -0.98 },
                  { id: "w8", height: 28, delay: -1.12 },
                  { id: "w9", height: 12, delay: -1.26 },
                  { id: "w10", height: 23, delay: -1.4 },
                  { id: "w11", height: 8, delay: -1.54 },
                ].map((bar) => (
                  <span
                    key={bar.id}
                    style={
                      {
                        "--bar-height": `${bar.height}px`,
                        "--bar-delay": `${bar.delay}s`,
                      } as CSSProperties
                    }
                  />
                ))}
              </div>
              <span className="landing-preview-caption">A voice that leaves room for yours.</span>
            </figure>
            <div className="landing-experience-copy">
              <p className="landing-eyebrow">Familiar intelligence. A new rhythm.</p>
              <h2>
                A conversation,
                <br />
                with <em>possibility.</em>
              </h2>
              <p className="landing-section-description">
                The agents you already rely on, just a little closer. Rio brings their knowledge and
                tools into a conversation that moves with you.
              </p>
              <div className="landing-features">
                <article>
                  <span className="landing-feature-number">01</span>
                  <div>
                    <h3>Say it as it comes.</h3>
                    <p>
                      Think out loud. Interrupt. Change direction. Speak and listen naturally,
                      without taking turns with a text box.
                    </p>
                  </div>
                  <AudioLines size={20} strokeWidth={1.4} aria-hidden="true" />
                </article>
                <article>
                  <span className="landing-feature-number">02</span>
                  <div>
                    <h3>Let a thought become action.</h3>
                    <p>
                      Your Hermes agent brings its tools and context. Look through notes, work on a
                      project, or follow an idea somewhere new.
                    </p>
                  </div>
                  <ArrowUpRight size={20} strokeWidth={1.4} aria-hidden="true" />
                </article>
                <article>
                  <span className="landing-feature-number">03</span>
                  <div>
                    <h3>Keep it personal.</h3>
                    <p>
                      Choose a voice and instructions for each agent. Your conversations,
                      connections, and settings stay behind sign-in.
                    </p>
                  </div>
                  <ShieldCheck size={20} strokeWidth={1.4} aria-hidden="true" />
                </article>
              </div>
            </div>
          </div>
        </div>
      </main>

      <section className="landing-setup" id="your-rio" aria-labelledby="setup-title">
        <div className="landing-width">
          <div className="landing-setup-heading">
            <div>
              <p className="landing-eyebrow">Your agents. Your way.</p>
              <h2 id="setup-title">
                Make yourself
                <br />
                <em>at home.</em>
              </h2>
            </div>
            <p>
              Bring the intelligence you trust.
              <br />
              Give it a voice that feels right.
              <br />
              The rest starts with hello.
            </p>
          </div>
          <ol className="landing-steps">
            <li>
              <span className="landing-step-index">
                01 <ArrowRight size={18} strokeWidth={1.3} aria-hidden="true" />
              </span>
              <h3>Bring your agent.</h3>
              <p>
                Connect your own Hermes Gateway in Settings. Keep each machine and profile in its
                own space.
              </p>
            </li>
            <li>
              <span className="landing-step-index">
                02 <ArrowRight size={18} strokeWidth={1.3} aria-hidden="true" />
              </span>
              <h3>Find your voice.</h3>
              <p>
                Add your Azure Foundry voice connection. Choose a voice, prompt, and tool
                permissions for each agent.
              </p>
            </li>
            <li>
              <span className="landing-step-index">
                03 <Check size={18} strokeWidth={1.3} aria-hidden="true" />
              </span>
              <h3>Follow the conversation.</h3>
              <p>
                Open Rio on your phone or computer and start talking. Text is there whenever you
                need it.
              </p>
            </li>
          </ol>
          <div className="landing-privacy" id="privacy">
            <ShieldCheck size={21} strokeWidth={1.4} aria-hidden="true" />
            <p>
              <strong>A private space, by design.</strong> Your settings require sign-in.
              Credentials are encrypted. You choose when your agent can act.
            </p>
            <a href="https://github.com/nocoo/rio" target="_blank" rel="noreferrer">
              Open source <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>

      <section className="landing-invitation" aria-labelledby="invitation-title">
        <div className="landing-invitation-ripples" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <img src="/rio-parrot.png" width="56" height="56" alt="" loading="lazy" />
        <p className="landing-eyebrow">A thought is a lovely place to start.</p>
        <h2 id="invitation-title">
          What’s on
          <br />
          your <em>mind?</em>
        </h2>
        <a className="landing-cta" href="/app">
          <span className="landing-cta-icon">
            <Mic size={20} strokeWidth={1.6} aria-hidden="true" />
          </span>
          Step into Rio
          <ArrowUpRight size={20} strokeWidth={1.5} aria-hidden="true" />
        </a>
        <p className="landing-invitation-note">
          Your own Hermes agent. Your own Azure voice connection.
        </p>
      </section>
      <footer className="landing-footer landing-width">
        <a className="brand-button" href="/" aria-label="Rio home">
          <Brand />
        </a>
        <span>A little closer to natural.</span>
        <div>
          <a href="#privacy">Your space</a>
          <a href="https://github.com/nocoo/rio" target="_blank" rel="noreferrer">
            GitHub <ArrowUpRight size={13} aria-hidden="true" />
          </a>
        </div>
      </footer>
    </div>
  );
}
