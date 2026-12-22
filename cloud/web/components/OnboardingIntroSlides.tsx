"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import type { Swiper as SwiperInstance } from "swiper";
import { A11y, Keyboard, Pagination } from "swiper/modules";
import { Swiper, SwiperSlide } from "swiper/react";
import { Button } from "./ui/Button";

const slides = [
  {
    src: "/onboarding/01-contactos.svg",
    alt: "La tarjeta de Sol pasa de Pendiente a Contactado en el tablero.",
    title: "Tus contactos, en un tablero.",
    description: "Importa tus contactos y gestiónalos como tarjetas, según el estado de la conversación."
  },
  {
    src: "/onboarding/02-historia.svg",
    alt: "Dos mensajes en la ficha de Sol dan paso a un café agendado para mañana a las 15:00.",
    title: "Cada conversación y café, anotado en el historial del contacto.",
    description: "Qué conversaron, qué te ofreció, qué quedaron de verse. No se te pierde nada."
  },
  {
    src: "/onboarding/03-planificar.svg",
    alt: "Al crear una cita en el calendario externo, Sol aparece en Mi semana y faltan dos cafés para la meta.",
    title: "Planifica tus próximos cafés con propósito.",
    description: "Coffeecito te sugiere los próximos contactos y te avisa los compromisos y acciones pendientes."
  },
  {
    src: "/onboarding/04-oportunidades.svg",
    alt: "La oportunidad de Líder de TI avanza de Identificadas a Oferta recibida.",
    title: "Registra tus oportunidades, etapa por etapa.",
    description: "Coffeecito se ocupa de ordenar y de llegar al objetivo. Tú, de los cafés y la conversación."
  }
];

export function OnboardingIntroSlides({ onExit, onStart }: { onExit?: () => void; onStart: () => void }) {
  const swiperRef = useRef<SwiperInstance | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  return (
    <section className="onboarding-intro-slideshow-area" aria-label="Introducción a Coffeecito">
      <div className="onboarding-intro-slideshow">
        <Swiper
          a11y={{
            enabled: true,
            firstSlideMessage: "Esta es la primera diapositiva",
            lastSlideMessage: "Esta es la última diapositiva",
            nextSlideMessage: "Mostrar la diapositiva siguiente",
            prevSlideMessage: "Mostrar la diapositiva anterior"
          }}
          className="onboarding-intro-swiper"
          grabCursor
          keyboard={{ enabled: true, onlyInViewport: true }}
          modules={[A11y, Keyboard, Pagination]}
          onSlideChange={(swiper) => setActiveIndex(swiper.activeIndex)}
          onSwiper={(swiper) => {
            swiperRef.current = swiper;
            setActiveIndex(swiper.activeIndex);
          }}
          pagination={{ type: "progressbar" }}
          slidesPerView={1}
          speed={420}
        >
          {slides.map(({ title, description, src, alt }, index) => (
            <SwiperSlide key={title}>
              <article className="onboarding-intro-slide">
                <h2>{title}</h2>
                <div className="onboarding-intro-art">
                  {index === activeIndex && (
                    <Image src={src} alt={alt} fill unoptimized loading="eager" draggable={false} />
                  )}
                </div>
                <p>{description}</p>
              </article>
            </SwiperSlide>
          ))}
        </Swiper>

        <div className="onboarding-intro-slide-navigation">
          <Button
            disabled={activeIndex === 0}
            icon="arrowLeft"
            onClick={() => swiperRef.current?.slidePrev()}
          >
            Anterior
          </Button>
          {activeIndex < slides.length - 1 ? (
            <Button icon="arrowRight" onClick={() => swiperRef.current?.slideNext()}>
              Siguiente
            </Button>
          ) : (
            <Button className="onboarding-intro-start" icon="arrowRight" onClick={onStart} tone="primary">
              Empecemos
            </Button>
          )}
        </div>
      </div>
      {onExit ? (
        <div className="onboarding-intro-replay-exit">
          <Button onClick={onExit} tone="ghost">Salir del tutorial</Button>
        </div>
      ) : null}
    </section>
  );
}
