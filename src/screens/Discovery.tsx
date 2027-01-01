import { Compass, Globe2, Radio, Search } from "lucide-react";
import { MobileMenuButton } from "../components/MobileMenuButton";

export function Discovery() {
  return (
    <div className="page discovery-page">
      <header className="page-head">
        <div>
          <p className="page-date date-line">Открытые каталоги</p>
          <div className="page-title-row">
            <h1 className="serif">Discovery</h1>
            <MobileMenuButton className="page-menu" />
          </div>
          <p className="page-sub">
            Бесплатная музыка и аудиокниги с открытыми лицензиями
          </p>
        </div>
      </header>

      <section className="discovery-hero">
        <div className="discovery-hero-icon">
          <Compass size={28} />
        </div>
        <div>
          <span className="eyebrow">Следующий этап</span>
          <h2 className="serif">Открытые каталоги подключаются</h2>
          <p>
            На этапе 1 раздел уже есть в навигации. На этапе 3 здесь появятся
            подборки и поиск по Internet Archive, Wikimedia Commons, Jamendo и
            Openverse — с прослушиванием перед скачиванием и сохранением
            лицензии.
          </p>
          <div className="discovery-badges">
            <span>Internet Archive</span>
            <span>Wikimedia Commons</span>
            <span>Jamendo</span>
            <span>Openverse</span>
          </div>
        </div>
      </section>

      <div className="discovery-cards">
        <article className="discovery-card">
          <Search size={18} />
          <h3 className="serif">Встроенный поиск</h3>
          <p>
            Открытые каталоги будут автоматически искаться вместе с локальной
            библиотекой по названию и автору.
          </p>
        </article>
        <article className="discovery-card">
          <Globe2 size={18} />
          <h3 className="serif">Русскоязычный приоритет</h3>
          <p>
            Русские коллекции Internet Archive, Jamendo #russian, Openverse с
            фильтром языка и Wikimedia Commons — в первую очередь.
          </p>
        </article>
        <article className="discovery-card">
          <Radio size={18} />
          <h3 className="serif">Слушать до скачивания</h3>
          <p>
            Перед загрузкой трек можно будет прослушать целиком в отдельном
            мини-плеере, не теряя текущую книгу или музыку.
          </p>
        </article>
      </div>
    </div>
  );
}
