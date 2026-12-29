import legal from '../../server/legal.json'

// Shown while the app is still in development; deploy/kiadas.sh won't publish with a gap
const Fact = ({ children }) => children || <mark className="bg-alarm px-1 text-ink">[még hiányzik]</mark>

const DATA = [
  ['Név, felhasználónév, titkosított jelszó, edződ, és hogy mikor mit fogadtál el', 'A fiókod működtetése', 'A szolgáltatás nyújtása, GDPR 6. cikk (1) b)'],
  ['Kiosztott edzések, elvégzés, időtartam, egyéni csúcsok, versenyek és eredményeik, kommentek, az edző válaszai', 'Az edzésnapló vezetése', 'A szolgáltatás nyújtása, GDPR 6. cikk (1) b)'],
  ['Kliensként: profilkép, születési év, nem, cél', 'Hogy kövesd a fejlődésedet, és ha megosztod, az edződ megismerjen, és hozzád igazítsa az edzést', 'Hozzájárulásod, amelyet a mező kitöltésével adsz meg, GDPR 6. cikk (1) a)'],
  ['Edzőként: profilkép, összefoglaló, bemutatkozás, szakterület, végzettség, szolgáltatások', 'Hogy a klienseid megismerjenek', 'Hozzájárulásod, amelyet a mező kitöltésével adsz meg, GDPR 6. cikk (1) a)'],
  ['Pulzus, maximális pulzus, pulzuszónák, testsúly, magasság, alvás, energia, izomláz, valamint amit a kommentben vagy a célodnál az egészségedről írsz', 'Hogy az edződ hozzád igazítsa az edzést, és te is kövesd a fejlődésedet', 'Kifejezett hozzájárulásod, GDPR 6. cikk (1) a) és 9. cikk (2) a)'],
  ...(legal.mail ? [['E-mail-cím, ha megadod, és hogy mikor erősítetted meg', 'Hogy e-mailben szóljunk az edzésekről és a válaszokról, edzőként a klienseid mai edzéséről', 'Hozzájárulásod, amelyet a cím megadásával és megerősítésével adsz meg, GDPR 6. cikk (1) a)']] : []),
  ['IP-cím a szervernaplóban és a belépési próbálkozásoknál', 'Az oldal védelme', 'Jogos érdek: a biztonságos működés, GDPR 6. cikk (1) f)'],
]

const Part = ({ title, children }) => (
  <section>
    <h2 className="mb-2 text-xl">{title}</h2>
    <div className="space-y-3 leading-relaxed">{children}</div>
  </section>
)

export default function PrivacyView() {
  return (
    <main className="mx-auto max-w-3xl space-y-10 px-5 py-10 md:py-16">
      <div>
        <a href="#/" className="link inline-flex items-center">← Az appba</a>
        <h1 className="mt-4 text-4xl md:text-5xl">Adatkezelési tájékoztató</h1>
        <p className="mt-3 text-dust">Változat: {legal.version}</p>
      </div>
      <Part title="Ki kezeli az adataidat?">
        <p><Fact>{legal.operator}</Fact>, e-mail: <Fact>{legal.email && <a className="text-lilac underline" href={`mailto:${legal.email}`}>{legal.email}</a>}</Fact>. Az app ingyenes tesztverzió, 18 éven felülieknek.</p>
      </Part>
      <Part title="Milyen adatot, miért?">
        <ul className="border-t border-line">
          {DATA.map(([what, why, basis]) => (
            <li key={what} className="border-b border-line py-4">
              <p className="font-bold">{what}</p>
              <p className="mt-1">{why}</p>
              <p className="mt-1 text-sm text-dust">Jogalap: {basis}</p>
            </li>
          ))}
        </ul>
      </Part>
      <Part title="Ki látja?">
        <p>A naplódat te, az edződ és az app főadminja. A kommentedet, a pulzusodat és azt, hogy hogy vagy, más kliens nem látja. Ha edzőt váltasz, a korábbi edződ a naplódat többé nem látja.</p>
        <p>A versenyeidet te, a mostani edződ és a főadmin látja. Az új edződ a korábbi edződdel váltott kommenteket nem látja.</p>
        <p>Az edződ egy áttekintőben látja, ki végzett, ki hagyott ki edzést, és mikor lesz a következő versenyed. Ha megadtad, hogy hogy vagy ma, az app a rossz értékeket kiemeli neki. Döntést az edződ hoz, nem az app.</p>
        <p>A kliens profilját, a képével és a testsúlyával együtt, az appban csak ő maga látja. Ha bekapcsolja „Az edzőm láthatja” kapcsolót, a mostani edzője is látja. Edzőváltáskor ez magától kikapcsol. A főadmin csak akkor látja, ha ő a kliens edzője, és a kliens ezt bekapcsolta. Az edző profilját a saját kliensei és a főadmin látják. A profilképeken nem használunk arcfelismerést.</p>
        {legal.mail && <p>Az e-mail-címedet az appban csak te látod. Ha az edződ kér esti összefoglalót, abban benne van a neved, a csoportod neve, és hogy késznek jelölted-e az aznapi edzést. Komment, pulzus, a „Hogy vagy ma?” válaszod és az edzés címe sosem kerül e-mailbe.</p>}
        <p>A terem kijelzőjén az aznapi edzés mellett ott lehet a neved, és hogy kész vagy-e vele.</p>
        <p>Az adatokat <Fact>{legal.hosting}</Fact> tároljuk. A cég adatfeldolgozóként, a mi utasításaink szerint kezeli őket. Mivel amerikai cégről van szó, előfordulhat, hogy az Egyesült Államokból is hozzáférnek az adatokhoz. Ezt az EU–USA adatvédelmi keretrendszer (Data Privacy Framework) szerinti tanúsítványa fedezi, ha pedig az megszűnne, az EU általános szerződési feltételei. A szerződés <a className="text-lilac underline" href="https://www.digitalocean.com/legal/data-processing-agreement" rel="noreferrer">itt olvasható</a>.</p>
        {legal.mail && <p>Az e-maileket a Scaleway (Scaleway SAS, Franciaország) küldi, adatfeldolgozóként, a mi utasításaink szerint. Az adatokat Franciaországban és az EU-ban kezeli. A levél szövegét kézbesítés után törli. Nem figyeljük, hogy megnyitod-e a levelet, vagy rákattintasz-e valamire.</p>}
        <p>Az adataidat nem adjuk el, és reklámra nem használjuk.</p>
      </Part>
      <Part title="Meddig marad meg?">
        <p>Amíg van fiókod. Ha törlöd, az adataid azonnal kikerülnek az appból, a biztonsági mentésekből pedig 30 napon belül. A szervernaplók {legal.serverLogDays} nap után törlődnek.</p>
        {legal.mail && <p>Az e-mail-címed törléskor vagy leiratkozáskor azonnal kikerül az appból, a biztonsági mentésekből 30 napon belül. A Scaleway küldési naplójában a címed, a levél tárgya és az időpont marad meg, ezt legalább háromhavonta töröltetjük. A már elküldött levelek a címzett postafiókjában maradnak.</p>}
      </Part>
      <Part title="Kötelező megadni?">
        <p>A név, a felhasználónév és a jelszó kell a fiókhoz. Az egészségügyi adatok önkéntesek, nélkülük is használhatod a naplót. A profil minden mezője önkéntes. Ha kitörlöd, az appból azonnal, a biztonsági mentésekből 30 napon belül eltűnik.{legal.mail && ' Az e-mail-cím megadása is önkéntes, nélküle is mindent használhatsz.'}</p>
      </Part>
      <Part title="Jogaid">
        <p>Kérheted az adataid másolatát, javítását, törlését, a kezelésük korlátozását és hordozható formában való kiadását, és tiltakozhatsz a jogos érdeken alapuló kezelés ellen. A hozzájárulásod bármikor visszavonhatod a Fiók oldalon. Ez a korábbi adatkezelést nem teszi jogellenessé. Egy hónapon belül válaszolunk.</p>
        <p>Panaszt a Nemzeti Adatvédelmi és Információszabadság Hatóságnál (<a className="text-lilac underline" href="https://www.naih.hu" rel="noreferrer">naih.hu</a>) tehetsz, és bírósághoz is fordulhatsz.</p>
      </Part>
      <Part title="Süti">
        <p>Egyetlen süti van, amely belépve tart. Rólad nem születik automatikus döntés. A pulzuszónákat az app egy képlettel számolja, ez csak tájékoztató becslés.</p>
      </Part>
    </main>
  )
}
