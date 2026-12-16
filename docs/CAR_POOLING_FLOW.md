# InstaaWheels Car Pooling: poora flow

Ye document code padhkar banaya gaya hai (16 December 2026). Isme likha hai ki car pooling me kya bana hai, kaise chalta hai aur kahan kami hai.

## 1. Car pooling kya hai

Ek gaadi me ek hi taraf jaane wale log seat baant lete hain. Gaadi chalane wale ko is document me **host** kaha gaya hai, aur seat lene wale ko **rider**.

| Role | Kaam |
|---|---|
| Rider (user) | Ride dhoondhta hai, seat book karta hai |
| User host | Apni gaadi ki ride offer karta hai |
| Driver host | App ka driver apni ride offer karta hai |
| Pooling driver | Sirf pooling ke liye register hua driver |
| Owner | Apni pooling gaadiyan jodta hai |
| Admin | Gaadi approve karta hai, routes banata hai, bookings dekhta hai |

## 2. Ride kahan se aati hai

**A. Admin ka route (fixed route).** Admin route, pickup aur drop points, timing, chalne ke din aur gaadi set karta hai. Ye baar-baar chalta hai.

**B. User ki offer.** User apni gaadi se kisi ek tareekh ki ride daalta hai.

**C. Driver ki offer.** Driver kisi ek tareekh ki ride daalta hai.

## 3. Gaadi ka approval

| Gaadi kaise judi | Admin approval |
|---|---|
| User ne register ki | Zaroori. Gaadi edit karne par dobara approval |
| Pooling driver ka registration (mobile, OTP, details) | Zaroori |
| Owner ne jodi | Zaroori |
| Admin ne khud banayi | Apne aap approved |
| Driver ne ride offer ki aur uski pooling gaadi nahi thi | **Bina approval ke apne aap approved** |

Seats gaadi ke type se tay hoti hain: bike 1, sedan/hatchback/luxury 4, SUV 6, van 7. Admin ya driver profile me alag capacity ho to wo lagti hai.

## 4. Rider ka flow

1. Home se Car Pooling kholta hai.
2. Kahan se, kahan tak aur tareekh daalkar search karta hai.
3. Ride chunkar seat aur pickup/drop point chunta hai.
4. Request banti hai (rider koi admin fee nahi deta):
   - **Instant booking:** turant `confirmed`. Admin ke routes par aam taur par yahi hota hai.
   - **Approval wali:** `pending`. Host accept ya reject karta hai. User aur driver ki offers me default yahi hai.
5. Confirm hone par rider ko 4 ank ka **boarding OTP** dikhta hai.
6. Gaadi me baithte waqt OTP host ko batata hai.
7. Trip complete hone par booking `completed` ho jati hai.

**Niyam**
- Departure se 15 minute pehle booking band ho jati hai (route par badla ja sakta hai).
- Trip start hone ke baad naya booking nahi hota.
- `pending` request bhi seat rok kar rakhti hai.
- Apni hi offer ko book nahi kar sakte.
- Rider `pending` ya `confirmed` booking cancel kar sakta hai, seat khali ho jati hai.

## 5. User host ka flow

1. Apni gaadi register karta hai (model, number, type, color).
2. Admin approve karta hai.
3. Ride offer karta hai: kahan se, kahan tak, tareekh, time. Admin ne **offer fee** on ki ho to pehle online pay karta hai, phir ride publish hoti hai.
4. Request aane par push notification aata hai, wo accept ya reject karta hai.
5. Trip **Start** karta hai.
6. Har rider ka OTP daalkar **Board** karta hai.
7. **Complete** karta hai.

## 6. Driver ka flow

1. Driver ride offer karta hai (free), ya pooling driver ke roop me register hota hai.
2. Pooling bookings screen par apni trips aur riders dekhta hai.
3. Pending request accept ya reject karta hai.
4. Start, phir OTP se Board, phir Complete.

Start tabhi hota hai jab trip aaj ki (ya pichli tareekh ki) ho aur kam se kam ek confirmed rider ho.

## 7. Admin ka flow

| Menu (Car Pooling) | Kaam |
|---|---|
| Pending Pooling Drivers | Nayi gaadi/driver approve karna |
| Pooling Vehicles | Gaadi banana, badalna, hatana |
| Routes & Stops | Fixed routes, points, timing, niyam, **User Offer Fee** on/off aur uski kamai |
| Pooling Bookings | Sari bookings, status badalna |

"Pooling Commission" menu abhi chhupa hua hai.

## 8. Status ka matlab

**Booking:** `pending` → `confirmed` → `boarded` → `completed`

Dusre ant: `rejected` (host ne mana kiya), `cancelled` (rider, host, admin ya system), `no_show` (rider board nahi hua).

**Trip:** `scheduled` → `started` → `completed`, ya `expired` (time nikal gaya aur start nahi hui).

**Expire:** user/driver ki offer ka departure time aate hi, agar trip start nahi hui, to ride `expired` ho jati hai aur pending requests cancel ho jati hain.

## 9. Paisa

| Cheez | Haalat |
|---|---|
| Offer fee (user host → admin, online Razorpay) | Chalu, admin ke on/off par |
| Driver ki ride offer | Free (driver subscription deta hai) |
| Rider ki seat request | Free |
| Seat ka fare | Band. Booking me 0 save hota hai |
| Admin commission, owner share, driver earning, service tax | Band |

Fare aur commission ka code bana hua hai, par band (hidden) rakha gaya hai. Rider aur host aapas me cash dein to app uska hisaab nahi rakhta.

**Offer fee wapas kab hoti hai:** sirf tab jab payment ke baad ride publish nahi ho paati (error, ya fee/details badal gayi). Host khud cancel kare ya ride expire ho jaye to wapas **nahi** hoti.

## 10. Notifications

| Kab | Kisko |
|---|---|
| Approval wali request aayi | Host |
| Request accept ya reject hui | Rider |

Instant booking, rider ke cancel, host ke ride cancel, expire aur admin ke status badalne par koi notification nahi jata.

## 11. Web app me kya screen bani hai

| Kaam | User app (web) | Driver app (web) |
|---|---|---|
| Search aur booking | Hai | - |
| Ride offer karna | Hai | **Screen nahi** |
| Accept / reject | Hai | Hai |
| Start / OTP board / Complete | **Screen nahi** | Hai |
| Offer fee pay karna | Hai | - |

Jahan "screen nahi" likha hai, wahan backend API bani hui hai. Flutter apps me ye screens hain ya nahi, is document me check nahi hua (Flutter code is project me nahi hai).

## 12. Kamiyan jo audit me mili

Zyada zaroori pehle.

1. **Host departure time ke baad trip start nahi kar sakta.** User/driver ki offer time aate hi `expired` ho jati hai. 10:00 baje ki ride 10:01 par start nahi hogi.
2. **Web app me user host apni ride start, board ya complete nahi kar sakta.**
3. **Ride cancel ya expire hone par offer fee wapas nahi hoti.**
4. **Host ride cancel kare to riders ko pata nahi chalta** (notification nahi). Trip start hone ke baad bhi cancel ho sakti hai.
5. **Driver ki gaadi bina admin approval ke chal jati hai** (section 3).
6. **"Women only" option sirf save hota hai**, booking me check nahi hota. Luggage aur detour bhi sirf jaankari hain.
7. **Admin status badle to na paisa wapas hota hai, na trip ka hisaab**, na kisi ko notification.
8. **Boarding OTP par galat koshish ki koi limit nahi hai.**

## 13. Short me

Ride dhoondhna, offer karna, seat book karna, approval, OTP boarding, trip complete aur admin management ka backend bana hua hai. Paise wala hissa (fare aur commission) band hai, sirf user host ki offer fee chalti hai. Pass ya subscription car pooling me nahi hai.
