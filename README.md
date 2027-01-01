# Stickies

Úkoly ve stylu sticky notes, navržené tak, aby se s nimi dobře pracovalo i při ADHD a dalších odlišnostech pozornosti. Kategorie jsou podstránky v boční liště, každý lístek má barvu své kategorie, každý úkol jde rozepsat na kroky, záložka **Plán a energie** doporučí podle energie a vytížení, kolik toho dnes zvládneš, a úkol můžeš dělat v režimu **Soustředění** s viditelným časovačem. Data každého uživatele jsou v **databázi Supabase** a chrání je přihlášení (e-mail + heslo) a pravidla Row Level Security.

Statický web bez build kroku. Funguje i jako aplikace na mobilu.

## 1. Nasazení na GitHub Pages
1. Soubory jsou v kořeni repozitáře. **Settings → Pages**: Source `Deploy from a branch`, větev `main`, složka `/ (root)`.
2. Web běží na `https://TVOJE-JMENO.github.io/stickies/`.

## 2. Backend: Supabase
Projekt `stickies` (region eu-central-1). Adresa a **veřejný** (publishable) klíč jsou na začátku `cloud.js`. Ten klíč je určený do prohlížeče a sám o sobě k datům nedává přístup.

Schéma (viz migrace v Supabase):
- `user_data`: jeden řádek na uživatele (`user_id`, `data` jsonb, `rev`, `updated_at`). `data` má stejný tvar jako dřív `data/<jmeno>.json`.
- `user_data_history`: snapshot po každém uložení, posledních 300 verzí na uživatele (náhrada za historii commitů).
- `allowed_emails`: seznam e-mailů, které si smí vytvořit účet. Z aplikace není čitelná ani zapisovatelná.

### Přidání nového uživatele
V SQL Editoru ve Supabase: `insert into public.allowed_emails (email) values ('jmeno@example.com');` (malými písmeny). Pak si ten člověk v aplikaci klikne na **Vytvořit účet**, potvrdí e-mail a nastaví heslo.

### Jednorázové nastavení v Supabase (Authentication)
- **URL Configuration → Site URL**: adresa webu (https://naladova-princezna.github.io/stickies/). Bez toho míří odkazy z e-mailů jinam.
- **Sign In / Providers → Email**: ponech zapnuté potvrzování e-mailu. Registraci hlídá `allowed_emails`.
- Pro víc než pár e-mailů za hodinu si nastav vlastní SMTP (výchozí odesílání je silně omezené).

### Bezpečnost
- Každý uživatel vidí a mění jen svůj řádek (RLS: `user_id = auth.uid()`). Ostatní účty, anonymní přístup i klient při mazání dokumentu odmítá databáze.
- `rev` a `updated_at` nastavuje databáze, klient je podvrhnout nemůže.
- V repozitáři už nejsou žádné tokeny.
- Heslo drží Supabase Auth (hash), aplikace ho nikam neukládá.

### Jak ukládání funguje
- Změny se po 1,5 s uloží jako jeden zápis. Zápis je podmíněný číslem verze (`rev`), takže se nic nepřepíše naslepo.
- Zařízení si změny stahují při návratu do aplikace a každých 45 s.
- Souběžné změny se sloučí po jednotlivých úkolech (vyhrává novější změna). Offline se pracuje normálně a odešle se po připojení.
- Smazané položky se v datech drží 60 dní, aby se smazání přeneslo i na dlouho offline zařízení.
- V nabídce **Účet a záloha** je ruční záloha a načtení zálohy.
- Místní kopie dat ze starší verze (GitHub) se při prvním přihlášení na zařízení převezme a sloučí, takže se neztratí ani změny udělané offline.

## 4. Jak se s tím pracuje
- **Nástěnka** (úvodní stránka, styl Trello): čtyři sloupce **Hoří** (termín nebo priorita), **V procesu**, **Počká** a **Zablokováno** (důležité, ale teď se na tom nedá pracovat, karta je šrafovaná a „Nevím, kde začít“ ji přeskakuje). Sloupec Dnes není, kartu na dnes dáš tak, že ji přetáhneš do dnešního dne v Plánovači. Karta si pak ve svém sloupci nese čas a stránka **Dnes** ji ukazuje. Karta je úkol. Přetažením (myší, na dotyku po krátkém podržení, Esc tažení zruší) ji přesuneš do jiného sloupce nebo změníš pořadí. Přesun mění status a skupinu úkolu, pořadí ve sloupci je `pos`. Úkol splníš odškrtnutím na kartě (vrátí ho tlačítko Zpět), hotové karty z nástěnky mizí. Pod každým sloupcem je **Přidat kartu** (Enter přidá a nechá pole otevřené, Esc zavře). Tlačítko **⋯** na kartě nabídne přesun bez tažení, úpravu a smazání. Kategorie jsou štítky karet a filtr nahoře. Klávesa **N** otevře přidání karty do sloupce Počká. Tlačítko **Nevím, kde začít** je i tady. Odkaz `#/zasobnik` vede na nástěnku. Žádné termíny na kartách nejsou. Karta, na kterou se 14 dní nesáhlo, zesvětlá a ukáže „Čeká N týdnů“ (bez červené a bez výčitek).
- **Plán a energie** (`#/plan`, v postranním menu „Plán a energie“, v dolní liště „Plán“): týdenní nebo denní kalendář vedle nástěnky. Kartu přetáhneš ze seznamu vpravo do času (na mobilu klepneš do času nebo zvolíš ⋯ → Naplánovat). Blok jde přesouvat, tažením za spodní okraj prodloužit a přetažením zpět do seznamu zrušit. Blok je jen čas práce, ne termín. Plánování na dnes přesune kartu do Dnes. Nad seznamem karet je kompaktní **Energie dnes**: třemi předvolbami nastavíš energii a vytížení a dostaneš větu, co dnes zvládneš. Pracovní doba a zobrazení se pamatují jen v tomto zařízení. Tlačítko **Do kalendáře** stáhne budoucí bloky jako `.ics` (opačný směr, tedy zapisovat bloky přímo do Googlu, statická aplikace neumí).
- **Kalendáře v plánu** (tlačítko **Kalendáře** v Plánu): vložíš iCal odkaz z Google Kalendáře, iCloudu (Apple) nebo Outlooku a události se ukážou v plánu jako pruhované pole jen ke čtení, celodenní nahoře v záhlaví dne. Tlačítko **Schovat kalendář / Zobrazit kalendář** je hromadně vypne a zapne (pamatuje se v zařízení), každý kalendář jde navíc schovat zvlášť. Odkazy se ukládají v synchronizovaných datech. Stahuje je a čte (včetně opakování, výjimek, časových pásem) Supabase Edge Function `supabase/functions/calendar-feed` (jen pro přihlášené, jen servery Googlu, iCloudu a Outlooku, limit 6 MB a 10 s). Nasazení: `supabase functions deploy calendar-feed`.
- **Boční nabídka** jde sbalit do úzké lišty s ikonami (šipka nahoře) a sekce Kategorie se rozbaluje a sbaluje; obojí se pamatuje v zařízení.
- **Rutiny**: opakující se seznamy úkolů (viz níže).
- **Vytisknout úkoly** (tlačítko ve spodu postranního panelu): vytiskne úkoly ze všech kategorií po kategoriích. Volitelně s kroky a s hotovými úkoly. V okně tisku jde zvolit uložení do PDF.
- **Přehled**: historie energie a vytížení, statistiky a odhad (viz níže).
- **Kategorie** v boční liště (na mobilu tlačítko *Kategorie*): vlastní nástěnka se stejnými sloupci jen pro tuto kategorii.
- **Lístky jsou barevné podle kategorie**, i ty hotové (tlumeněji, s barevným pruhem).
- **Rozepsat / rozbalit**: každý úkol má tlačítko *Rozepsat*. Kroky se píšou rovnou na lístku (Enter = další krok), odškrtávají se a jdou sbalit. *Vložit šablonu kroků* dá čtyři startovní kroky. *Udělat z kroků samostatné úkoly* rozdělí úkol na nezávislé lehké úkoly (jde vrátit tlačítkem Zpět).

### Zobrazení Kapacita hlavy
V nastavení (**Pohodlí a vzhled → Zobrazení nástěnky**) jde místo sloupců zapnout **Kapacita hlavy**. Hlava má 100 GB: malá věc 3, střední 6, velká 10, hlučná myšlenka 12, systém 6 GB.
- **Teď**: všechno, co není odložené. **Uvolnit místo** nechá na dnes 3 věci, zbytku dá den (nejvýš 3 na den) a starosti pustí. Jde vrátit tlačítkem Zpět.
- **Psaní**: den v textu (zítra, v pátek, příští týden) věc odloží, „!“ na konci ji dá na dnes, věta jako „co když…“ se zapíše jako hlučná myšlenka.
- **Později**: věci se v daný den samy vrátí. Není to termín, nic nehoří ani nepropadá.
- **Pustit**: po 30 dnech se smažou, do té doby jdou vrátit.
- Nahoře je velké procento a pruh úložiště v barvách kategorií. Tři věci „na řadě“ jsou velké karty, plocha odpovídá GB a názvy jsou velkými písmeny.
- Ostatní věci shrnuje panel **Dalších N**. Klepnutím se rozbalí všechny.
- **Na monitoru** se přehled vejde bez posouvání. Akce na kartě se ukážou po najetí myší.

### Pleť
V **Aplikacích** je **Pleť**: zadáš typ pleti, co chceš řešit, město a produkty (účinné látky, textura, SPF, pro jakou pleť, jak často, datum otevření, parfemace), a podle počasí (teplota, UV, vlhkost, vítr z open-meteo.com) dostaneš ranní a večerní rutinu na dnes a zítra. Kyseliny a retinol se nikdy nesejdou v jeden večer. Data zůstávají jen v daném zařízení. Pravidla jsou v `plet-logic.js`.

### Stav dne a doporučení
Zadáš energii a vytížení dne (rychle přes předvolby nebo posuvníkem). Aplikace spočítá kapacitu v bodech (lehký 1, střední 2, náročný 4) a řekne, kolik úkolů a jakých dnes dává smysl, co se ještě vejde a kdy je plán přeplněný. V zásobníku označí lístky, které se k dnešku hodí. Je to pomůcka, ne diagnóza. Konstanty se dají upravit v `plan.js` (`CFG`).

### Rutiny
Stránka **Rutiny** v menu je pro seznamy úkolů, které se ti čas od času opakují (třeba úklid bytu).
- **Nová rutina**: název, kategorie, jak často ti to má aplikace připomenout (ručně, týdně, po 2 týdnech, měsíčně…) a úkoly, každý na nový řádek. U prvního použití je tlačítko s hotovým příkladem *Úklid bytu*.
- **Přidat do úkolů** vloží všechny úkoly rutiny jako lístky do zvolené kategorie (do zásobníku). Co už z rutiny máš nehotové, se nepřidá podruhé.
- Když je rutina na řadě, ukáže to počítadlo u položky Rutiny a štítek „Na řadě“ a tlačítko *Přidat do úkolů* na stránce Rutiny. Nic se samo nepřidá, aby tě aplikace nezahltila.
- Rutiny jsou součástí dat uživatele a synchronizují se stejně jako úkoly. Smazání rutiny nesmaže úkoly, které z ní už vznikly. Smazání kategorie smaže i její rutiny.

### Přehled: historie energie, statistiky a odhad
Každý den, kdy zadáš **Stav dne** (energie a vytížení), se uloží do tvých dat jako jeden záznam. Chybějící den můžeš doplnit tlačítkem *Doplnit den* na stránce **Přehled**, špatný záznam upravit nebo smazat.

Co Přehled ukazuje:
- **Odhad na dnes a dalších 6 dní** (energie i vytížení s pravděpodobným rozmezím). Od 7 zadaných dnů. Ve Stavu dne je podle odhadu předvyplněno, dokud dnešek nezadáš. Rozhoduješ vždy ty.
- **Posledních 30 dní** v grafu a odhad tečkovaně.
- **Týdenní rytmus** (průměr podle dne v týdnu), od 14 dní.
- **Tvůj cyklus (experimentální)**: když se v datech zřetelně opakuje vzorec po 18–45 dnech, aplikace ho najde, ukáže, v které části právě jsi, a kdy čekat vyšší a nižší energii. Hledá se až od 35 zadaných dní. Volitelně můžeš označit začátek svého pravidelného cyklu (stačí 2×), odhad je pak přesnější.
- **Kolik zvládneš při jaké energii**: průměr splněných úkolů a bodů v pásmech nízké, střední a vysoké energie (od prvního splněného úkolu v aplikaci).

Jak odhad vzniká (kód je v `stats.js`, testy na umělých datech ověřují, že cyklus najde a že v šumu nebo při pomalém trendu cyklus nevymýšlí):
1. odečte se průměr a vliv dne v týdnu (zmenšený, když je dat málo),
2. ze zbytku se hledá opakování nebo se použijí tvoje označené začátky,
3. zbytky se složí podle pozice v cyklu a vyhladí,
4. odhad = průměr + den v týdnu + cyklus (zmenšený podle jistoty) + doznívající vliv posledních dní.

**Je to statistika z tvých vlastních záznamů, ne měření a ne zdravotní pomůcka.** Čím víc dní zadáš, tím lepší odhad. Nepravidelný život (nemoc, cestování, zkouškové) odhad zhorší. Když ti nesedí, ignoruj ho.

### Teď a Vision board

Na stránce **Vision board** (`#/vize`, dříve Hlava) si zadáš sen, k němu fotku a nepovinný první krok. Sny tvoří koláž nebo mřížku, jdou označit jako splněné a celý board se dá stáhnout jako tapeta do mobilu, na plochu nebo jako čtverec (PNG). Fotky se zmenší a ukládají se do tvých dat, nejvýš 30 snů. Tlačítko *První krok do úkolů* z kroku udělá kartu. Staré záznamy z Hlavy zůstaly v datech, jen se nezobrazují. Ve Směru jsou nejvýš tři cíle s dalším krokem.

### Směr
Jedna stránka pro věci, které přesahují dnešek. Nahradila v menu samostatné položky Studium a Kariéra.
- **Priority týdne**: nejvýš 3 úkoly. **Nevím, kde začít** je nabízí přednostně. Od soboty se plánuje už další týden. Ukládají se u úkolu (`week` = datum pondělí).
- Pod nimi, kolik úkolů jsi za posledních 7 dní dokončila v kterých kategoriích.
- **Studium**: nejbližší termíny na 14 dní, co čeká na dořešení a kredity. **Kariéra**: cíl a rozdělané kurzy s dalším krokem.
- Ve Studiu je záložka **Teď** (jedna věc, rychlé přidání, termíny). **Zápisy** se ukážou, až nějaký existuje. Kurzy v Kariéře jsou sbalené na jeden řádek.

### Kariéra

Každý kurz má prioritu **Nutné / Důležité / Bonus**. Seznam je rozdělený do skupin podle priority, v každé je vidět prvních 6 karet a zbytek se rozbalí tlačítkem. Kurzy jde hromadně nahrát přes Účet a záloha → Načíst zálohu (JSON s polem `career`).
Stránka **Kariéra** v menu je malé kariérní poradenství: nahoře tvůj cíl, pod ním kurzy a certifikace, které k němu potřebuješ.
- U kurzu zadáš cenu, kolik je **zaplaceno** a kolik máš **našetřeno** (odloženo stranou), jak dlouho trvá **příprava** (hodiny, dny, týdny, měsíce), stav (*Zvažuju*, *Chci udělat*, *Připravuju se*, *Hotovo*) a **další krok**.
- **Přidat peníze** zapíše, že sis něco odložila, nebo že jsi zaplatila (volitelně z našetřených peněz).
- **Krok do zásobníku** vloží další krok jako úkol do kategorie *Kariéra* (když ji máš), jinak do naposledy použité kategorie.
- Souhrn **Peníze a čas** sčítá kurzy kromě těch, které jen zvažuješ: kolik stojí, kolik je zaplaceno, našetřeno a kolik ještě chybí, a délku přípravy.
- Kurzy jsou součástí dat uživatele (`career`) a synchronizují se stejně jako úkoly.

### Studium
Stránka **Studium** je studijní pomocník navržený tak, aby ses neztratila v povinnostech. Více studií vedle sebe (bakalářské, navazující, jiné).
- **Teď** ukazuje nahoře jedinou věc, která je na řadě (**Hotovo**, **Až jindy**), pod ní termíny, kredity a sbalenou práci. Nový uživatel dostane krátkého průvodce nastavením.
- **Termíny** (na záložce Teď): rychlé přidání jednou řádkou (text, předmět, termín jedním klepnutím, Enter), skupiny Dnes, Tento týden, Čeká na dořešení (klidná barva, žádná červená), Později, Bez termínu a Splněné. Každá skupina ukazuje jen pár položek, zbytek je za tlačítkem. Každá akce jde vrátit tlačítkem **Zpět**.
- **Předměty**: kompaktní seznam, který se po klepnutí rozbalí na podmínky. Filtr semestru a statutu, **Vložit víc najednou** (jeden předmět na řádek, zkratka a kredity jsou volitelné). Splněné předměty jsou sbalené.
- **Zápisy** z přednášek a cvičení, **Práce** (závěrečná práce, viz níže).

#### Práce: týdenní sprint na psaní
Sekce **Práce** (diplomová, bakalářská, disertační) je nástroj na to, aby se práce dala napsat v řádu dnů. Logika je v `diplomka.js` (bez DOM, jde spustit v Node), vykreslení v `studium.js`.
- **Harmonogram**: práce rozdělená do fází s daty a úkoly (tvorba, schůzka, testování, psaní, odeslání). Tlačítko **Nastavit plán na 4 týdny** spočítá fáze od dneška (zbytek týdne, pak tři týdny po sobě), nastaví sprint na fázi Psaní a ukazuje, která fáze právě běží a za kolik dní se odesílá vedoucí. U kapitol jde zapnout **Lze psát dřív** (nezávisí na modelech ani testování) a aplikace spočítá, kolik stran denně ušetříš ve fázi Psaní.
- **Sprint**: zadáš první a poslední den. Poslední den (od 4 dnů délky) je rezerva na revizi a odevzdání. Plán se pokaždé spočítá znovu z toho, co zbývá napsat, a rozloží se do zbývajících psacích dnů. Zameškaný den se nehromadí jako dluh, jen se mírně zvedne denní dávka. Dny jde označit jako **Volno**.
- **Dnes napsat**: jedna dávka stran a v které kapitole. Dávka v plánu se po zápisu stran snižuje, po překročení je dnešek hotový a zbytek se přerozdělí. Tempo nad 8 stran denně je označené jako náročné, nad 12 jako příliš vysoké (obě hranice jsou odhad, ne měření, konstanty `HARD` a `OVER` v `diplomka.js`). Žádné červené hlášky.
- **Zapsat stránky** přičte strany ke kapitole i do deníku psaní a jde vrátit tlačítkem Zpět.
- **Nevím, kde začít**: navrhne jeden malý krok (další nehotový oddíl rozpracované kapitoly). Bez časovače.
- **Kapitoly s oddíly**: každá má plánovaný rozsah, napsané strany, stav, poznámku a odškrtávací oddíly. **Vložit osnovu** nabídne obecné šablony (návrhová a ověřovací práce, teoretická práce) nebo vlastní text: kapitola na řádek, oddíly odsazené nebo s pomlčkou, rozsah na konci řádku třeba `(12)`. Šablony jsou obecné, uprav je podle své práce.
- **Parkoviště**: když při psaní chybí zdroj nebo obrázek, zapíšeš to a píšeš dál. Zaparkované věci jdou přiřadit ke kapitole.
- **Výstupy**: **Kostra do LaTeXu** (`\chapter`, `\section`, štítky, poznámky a parkoviště jako komentáře), **Brief pro Clauda** (osnova, stav, parkoviště a poslední konzultace jako text do chatu, u kapitoly zaměřený na ni) a **Vytisknout plán**.
- **Před odevzdáním**: obecný kontrolní seznam, který si upravíš podle pokynů své katedry.
- Nová pole jsou součástí `thesis` ve studiu (`sprint`, `log`, `parking`, `checklist`, u kapitol `target`, `note`, `sections`), starší data se při načtení doplní.
- Každý uživatel má **vlastní studia**, jsou součástí jeho souboru `data/<jméno>.json` (klíč `studies`) a synchronizují se stejně jako úkoly. Nový uživatel začíná s prázdnou stránkou a tlačítkem **Přidat studium**.
- **Tisk předmětů**: na stránce **Předměty** tlačítko *Vytisknout* vytiskne všechny předměty po semestrech: kód, název, kredity, statut, způsob ukončení a výsledek s datem. V okně tisku jde zvolit uložení do PDF.
- **Záloha a import**: *Nastavení a záloha* stáhne nebo zkopíruje všechna studia, a načte je zpět (i z jiného profilu).
- **Úkoly ze studia**: u studia (Upravit údaje o studiu) vybereš seznam, tedy kategorii Stickies. Podmínky předmětů a úkoly závěrečné práce se tam objeví jako lístky (výchozí jsou jen ty s termínem, jde zvolit všechny nesplněné). Odškrtnutí platí na obou místech. Termín lístku z předmětu jde změnit i ve Stickies (*Upravit úkol*, pole *Termín z předmětu*), propíše se do předmětu ve Studiu. Termín tam nejde smazat, protože lístky vznikají jen z podmínek s termínem (u režimu „všechny nesplněné“ ano). Změna názvu nebo termínu ve Studiu přepíše lístek, úpravy lístku se nevracejí, smazaný lístek se znovu nevytvoří. Splněný předmět a smazaná podmínka uklidí nesplněné lístky.
- Studium se zobrazuje v rámečku (`studium.html`, `studium.js`, `studium.css`). Slučuje se po studiích: při souběžné úpravě stejného studia na dvou zařízeních vyhrává novější uložení.
- Pozor: **známky a kredity jsou v datovém repozitáři** stejně jako úkoly. Platí vše z části o bezpečnosti výše.

## 5. Co v aplikaci pomáhá s ADHD (a proč)
| Potíž | Co aplikace dělá |
|---|---|
| Přehlcení množstvím úkolů | Dnes max. 5 lístků najednou, v kategoriích 6, zbytek za tlačítkem. Doporučený počet podle energie. Jeden sloupec, shora dolů. |
| Nevím, čím začít | Karta **Teď** s velkým *Začít soustředění*. **Vyber za mě** vybere vhodný úkol za tebe. |
| Těžko se rozjedu | Úkol jde rozepsat na malé kroky. První krok má zabrat pár minut. Režim soustředění nabízí „stačí 5 minut“. |
| Slepota k času | Soustředění s kruhovým odpočtem, časem v záložce prohlížeče a pípnutím na konci (jde vypnout). Po konci „Ještě 10 min“ nebo „Pauza 5 min“. |
| Rozhodovací paralýza | Rychlé předvolby energie a vytížení. Výchozí kategorie a náročnost se pamatují. |
| Myšlenky zapsat hned | Přidání úkolu zůstane otevřené, můžeš zapsat víc věcí za sebou. Kurzor zůstává ve vstupu. |
| Vina a stud | Žádné červené „po termínu“. Nehotové úkoly se přenášejí beze slova. Hlášky jsou laskavé. Smazání a většina akcí jde vrátit. |
| Dopamin | Odškrtnutí má drobnou oslavu (konfety) a kruh dokončení. Jde vypnout. |
| Smyslová citlivost | **Pohodlí a vzhled**: větší text, klidnější barvy, bez animací (respektuje i nastavení systému). |
| Ztracená rozepsaná věc | Rozepsaný text kroku se při synchronizaci nesmaže. |

Co aplikace **neumí**: připomínky a upozornění, když máš zavřené okno. To by vyžadovalo server.

## Soubory
| Soubor | K čemu |
|---|---|
| `index.html`, `style.css`, `app.js` | Aplikace |
| `board.css` | Vzhled nástěnky (sloupce, karty, tažení) |
| `plan.js` | Výpočet doporučení na dnes |
| `stats.js` | Statistiky a odhad energie |
| `studium.html`, `studium.js`, `studium.css` | Stránka Studium (studia, předměty, deadliny, zápisy, závěrečná práce) |
| `diplomka.js` | Logika sekce Práce: plán sprintu, osnova, zápis stran, LaTeX a brief |
| `cloud.js` | Přihlášení a ukládání dat na Supabase |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline režim a instalace na mobil |




### Našeptávač z hotových úkolů
Když píšeš nový úkol (na nástěnce i v přidání úkolu), nabídne se pod polem až pět podobných **hotových** úkolů. Po výběru se převezme stejná priorita (sloupec), stejný odhad času a náročnost i kategorie. Každý název se nabízí jednou, podle nejnovějšího splnění. Enter vybere zvýrazněnou položku, Esc nabídku zavře.

## Věrnostní karty
Stránka `karty.html` (+ `karty.js`, `karty.css`): barevné karty s čárovým nebo QR kódem na celou obrazovku, skenování kamerou, offline. Používá přihlášení Stickies (`cloud.js`) a tabulku `public.loyalty_cards` (RLS podle `auth.uid()`). Kódy kreslí `vendor/jsbarcode.min.js` a `vendor/qrcode.js` (zkopírované z npm, MIT).

## Šatník
Stránka `satnik.html` (+ `satnik.js`, `satnik.css`, `satnik-logic.js`), v menu **Aplikace**.
- Ovládání má spodní lištu (Dnes, Týden, +, Oblečení, Outfity) a hlavní akci pod palcem.
- **Dnes**: jeden návrh podle počasí a příležitosti, **Beru si to**, **Jiný**, srdíčko uloží. Klepnutím kus zamkneš.
- **Týden**: řádek na den, klepnutím upravíš. **Doplnit prázdné dny** a **Sbalit**.
- **Přidání**: dá se vybrat víc fotek najednou, název se doplní sám. Typy (tričko, košile, sako, džíny…) jsou v poli `KINDS` v `satnik.js` a samy nastaví sezonu a příležitost. Značka se našeptává a dá se podle ní filtrovat.
- **Business casual** je výchozí příležitost: přidává sako nebo svetr i v mírném počasí.
- **Oblečení** a **Outfity**: mřížka, statistiky nošení, uložené kombinace.
- Změny jdou vrátit tlačítkem **Zpět**.
- Data: tabulky `wardrobe_items`, `wardrobe_outfits`, `wardrobe_plan` a soukromý bucket `wardrobe` (RLS podle `auth.uid()`). Fotky se před nahráním zmenší na 720 px.
- Návrhy jsou pravidla v `satnik-logic.js`, bez AI a placeného API. Počasí dává open-meteo.com.
- Odstranění pozadí zvládne jen jednobarevné pozadí. Lepší výřez dá telefon (podržet prst na věci ve Fotkách a uložit).

## Učení
Stránka `ucim.html` (+ `ucim.js`, `ucim.css`, `ucim-read.js`, `ucim-logic.js`), v menu **Aplikace**. Z materiálu udělá myšlenkovou mapu „co umět“, kterou postupně odškrtáváš.
- **Úvodní obrazovka**: každý předmět je karta s náhledem jeho vesničky. Kytka (okvětní lístek = kapitola) zůstává uprostřed mapy a po kole zkoušení.
- **Mapa**: barevné bubliny, vždy jen jedna úroveň. Do větve se klepnutím zanoříš, list se klepnutím odškrtne.
- **Vesnička**: každý předmět má vlastní 3D ostrov (`ucim-village.js`, three.js v `vendor/`, MIT) v jedné ze čtyř barev. Každá naučená věc v předmětu je jeden kámen pro jeho ostrov. Zboření kameny vrátí, smazání předmětu smaže i vesničku (jde vrátit tlačítkem Zpět). Stav je ve sloupci `learn_maps.village`.
- **Hra** (`ucim-game.js`): denní kruh, ocenění s oslavou, bonusové kameny (+1 za každou pátou úlohu, +3 za splněný den, `plan.hit`) a hodnost ostrova od Tábořiště po Město podle počtu staveb. Žádná série, která se po vynechaném dni shodí.
- **Vyzkoušej mě**: kolo pěti náhodných neumených věcí z místa, kde zrovna jsi. 
- **Plán do zkoušky** (`ucim-plan.js`): zadáš datum, appka každý den rozdělí zbylé úlohy mezi zbývající dny. Vynechaný den ani napočítaná rezerva se neukládají jako dluh, jen se změní dávka. Den jde označit jako volno. Kapitola s „nanečisto“ v názvu se nechá na poslední dny (výchozí 3), kapitola začínající „Navíc“ přijde až po všem ostatním. Ostatní kapitoly se v dávce střídají. Stav je ve sloupci `learn_maps.plan`.
- **Nahrát materiál** (PDF, DOCX, PPTX, TXT, MD): čte se v prohlížeči, bez AI a bez placeného API. Bere záložky PDF, nadpisy, snímky a řádky začínající Definice, Věta, Lemma apod. Skeny a fotky nepřečte.
- **Přes Claude**: zkopíruje zadání, v chatu s Claudem přiložíš materiál a odpověď vložíš zpět. Běží v rámci předplatného.
- Ukládá se jen mapa (tabulka `public.learn_maps`, RLS podle `auth.uid()`), samotné soubory ne.
- `vendor/pdf.min.mjs` a `pdf.worker.min.mjs` jsou z balíčku `pdfjs-dist` 4 (Apache-2.0).

## Vzhled
Minimalistický styl v duchu Apple: systémové písmo (SF Pro na zařízeních Apple, jinde Inter), jedna akcentní modrá `#0071e3`, jemné oddělovače, pastelové lístky bez barevného pruhu. Barvy a písma jsou v proměnných na začátku `style.css`, strukturální úpravy v `apple.css` (načítá se jako poslední), stránka Studium má `apple-studium.css`. Světlý režim, tmavý zatím není.
