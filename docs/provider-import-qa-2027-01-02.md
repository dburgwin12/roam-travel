# Excursion provider import QA, 2027-01-02

These are point-in-time public product facts, not price guarantees. Roam only imports facts that are explicit, editable, and attributable to a permitted source. Photos and marketing copy are not copied by the direct importer.

## Trip.com direct public URL import

US [terms](https://us.trip.com/contents/service-guideline/terms.html) permit personal-use page extracts and require attribution; they prohibit isolated photo/graphics reuse and unlicensed commercial use. The observed [robots.txt](https://us.trip.com/robots.txt) does not disallow the exact numeric product path. The importer accepts only the US HTTPS host and exact product path, without private URLs, redirects, query parameters, cookies, or generic fetching.

Exact public HTML was retrieved once per sample through the available development network and passed through the application parser. Prices were compared with current public product views. This is live provider HTML/parse QA, not a claim that the protected Vercel runtime has been verified end-to-end.

| Public product | HTTP | Extracted, compared with listing | Result |
| --- | --- | --- | --- |
| [Kayaking/snorkeling in Cabo de Palos](https://us.trip.com/things-to-do/detail/114333860) | 200 | Cabo de Palos; USD 35.06 starting price per person | Match |
| [Cartagena specialty coffee tasting](https://us.trip.com/things-to-do/detail/114459728) | 200 | Cartagena; USD 30.40 starting price per person | Match |
| [Cartagena old-town food/history tour](https://us.trip.com/things-to-do/detail/114508526) | 200 | Cartagena; USD 56.82 starting price per person | Match |
| [Totumo Mud Volcano](https://us.trip.com/things-to-do/detail/110336696) | 302 | Sold out on public view, $0.00 placeholder | Correctly refused redirect; no imported price |

No duration was explicitly present in the supported structured metadata for the successful products; it remained blank. Runtime network verification is separate: the cloud development environment restricts DNS resolution, so the DNS-pinned production HTTPS helper safely returns null locally. The direct route should be tested on Vercel through an authenticated session.

## Other excursion providers

| Provider | Official terms and authorized API | Roam mode |
| --- | --- | --- |
| Viator | [Terms §4.2](https://www.viator.com/support/termsAndConditions) require express written permission for automated retrieval. [Partner API](https://docs.viator.com/partner-api/) offers authorized product content after partner access. [Robots.txt](https://www.viator.com/robots.txt) was reachable; crawler directives do not supersede the terms. | User-entered facts only; no automatic page retrieval. |
| GetYourGuide | [Terms §4.1](https://www.getyourguide.com/c/general-terms-and-conditions/) prohibit automated extraction without prior written consent. [Partner API integration](https://partner.getyourguide.support/hc/en-us/articles/13981133907613-API-integration-and-requirements) requires qualifying access. [Robots.txt](https://www.getyourguide.com/robots.txt) does not override those restrictions. | User-entered facts only; no automatic page retrieval. |
| Klook | [Terms §7.3.3(g)](https://www.klook.com/conditions/) prohibit crawling and scraping. [Affiliate program](https://affiliate.klook.com/home) offers approved API/data feeds. [Robots.txt](https://www.klook.com/robots.txt) does not override those restrictions. | User-entered facts only; no automatic page retrieval. |

All three fallback tests use actual public links and representative traveler-entered facts. No provider URL is fetched by either importer. The linked activity is preserved for the travel crew, with query strings and fragments stripped. Missing price/currency/basis or duration stays unset. Representative public references:

- Viator: [Rosario Islands boat tour](https://www.viator.com/tours/Cartagena/Boat-Tour-in-the-Rosario-Islands-with-Lunch/d4498-366502P3), public starting price USD 110; price basis was not verified and remains unspecified.
- GetYourGuide: [5 Island Boat Tour with Night Bioluminescent Stop](https://www.getyourguide.com/cartagena-l362/tour-of-the-5-best-islands-of-the-rosary-bioluminescent-pl-t481807/), advertised duration 13 hours, no imported price.
- Klook: [Oceanarium / Playa Blanca day tour](https://www.klook.com/activity/107805-tour-from-cartagena-to-baru-islands-plankton/), USD 85.75 on the [public product list](https://www.klook.com/experiences/list/-tours-experiences/g4213/); basis remains unspecified.

The local fallback path parses user-pasted labeled facts; it is not a direct provider API integration. The user's screenshot flow needs its own end-to-end OCR verification. No private booking details or other traveler information was accessed or saved for QA.
