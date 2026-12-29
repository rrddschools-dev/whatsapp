const makeWASocket = require('@whiskeysockets/baileys').default;
const { useMultiFileAuthState, DisconnectReason, Browsers, fetchLatestBaileysVersion, fetchLatestWaWebVersion, downloadMediaMessage, generateWAMessageFromContent, proto, normalizeMessageContent } = require('@whiskeysockets/baileys');
const pino = require('pino');
const qrcodeTerminal = require('qrcode-terminal');
const QRCode = require('qrcode');
const express = require('express');
const axios = require('axios');
const PDFDocument = require('pdfkit');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const crypto = require('crypto');
const ffmpegPath = require('ffmpeg-static');
const ffmpeg = require('fluent-ffmpeg');
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');

if (ffmpegPath) {
    ffmpeg.setFfmpegPath(ffmpegPath);
}

let updateAttendanceSmsStatus, testDbConnection;
try {
    const db = require('./db');
    updateAttendanceSmsStatus = db.updateAttendanceSmsStatus;
    testDbConnection = db.testDbConnection;
    if (testDbConnection) testDbConnection();
} catch (e) {
    console.log('⚠️ db.js उपलब्ध नहीं है या स्किप किया गया।');
}

const AUTH_FOLDER = path.join(__dirname, 'auth_info_baileys');
const GOOGLE_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbz1CPviWaISRLeTB6wgSPKSjep78v7a48cHjs5-n9q4sPGUM_jqlWA2aUd2qbhUXKBC/exec";
const GAS_TOKEN = encodeURIComponent(process.env.API_TOKEN || "");
const HINDI_FEMALE_VOICE = "hi-IN-SwaraNeural";
// 🛡️ ग्लोबल क्रैश शील्ड (नेटवर्क या FFmpeg झटके पर सर्वर कभी बंद नहीं होगा)
process.on('uncaughtException', (err) => console.error('⚠️ Uncaught Exception:', err.stack || err.message));
process.on('unhandledRejection', (reason) => console.error('⚠️ Unhandled Rejection:', reason && reason.stack ? reason.stack : reason));

// 📞 100% सटीक भारतीय नंबर क्लीनर (0, +91, .0 डेसिमल, डबल नंबर — सब सही करेगा)
function normalizeIndianPhone(raw) {
    if (!raw) return null;
    const parts = String(raw).split(/[/,\n|;]+/);
    for (const part of parts) {
        let d = part.trim().replace(/\.\d+$/, '').replace(/[^0-9]/g, '').replace(/^0+/, '');
        if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
        else if (d.length > 12 && d.startsWith('91')) d = d.slice(2, 12);
        if (/^[6-9]\d{9}$/.test(d)) return '91' + d;
    }
    return null;
}

// 🌺 1 से 31 तारीख के प्रातःकालीन प्रेरणादायी विचार (IN-TIME QUOTES)
const inQuotes = {
    1: "एक नए महीने की शुरुआत! आइए, नए संकल्पों के साथ बच्चों के भविष्य को उज्ज्वल बनाएं।",
    2: "शिक्षक वह दीप है जो स्वयं जलकर दूसरों के जीवन को आलोकित करता है। आपका स्वागत है!",
    3: "आप केवल विषय नहीं पढ़ाते, आप देश के भावी नागरिकों का निर्माण करते हैं। शुभ प्रभात!",
    4: "ज्ञान बांटना ही संसार का सबसे महान कार्य है। आपकी मेहनत से कई सपने साकार हो रहे हैं!",
    5: "सफल शिक्षक वह है जो बच्चों में सीखने की जिज्ञासा जगाए। आइए, आज कुछ नया सिखाएं!",
    6: "आपकी एक मुस्कान और मार्गदर्शन से किसी बच्चे का पूरा दिन बदल सकता है। शुभ प्रभात!",
    7: "शिक्षा की जड़े कड़वी होती हैं, पर उसका फल बहुत मीठा होता है। आपकी लगन को नमन!",
    8: "उत्कृष्टता कोई कार्य नहीं, बल्कि एक आदत है। आज फिर एक नई ऊर्जा के साथ शुरुआत करें!",
    9: "सकारात्मक सोच और निष्ठा से किया गया अध्यापन हमेशा अमर रहता है। आपका दिन शुभ हो!",
    10: "बच्चों के मन में ज्ञान का बीज बोना ही शिक्षक का असली सौभाग्य है। कर्मभूमि में स्वागत है!",
    11: "धैर्य और लगन ही एक महान शिक्षक की पहचान है। आपकी उपस्थिति हमारे लिए गर्व की बात है!",
    12: "सच्चा शिक्षक वह है जो बच्चे को उसके भीतर की क्षमता का अहसास कराए। शुभ प्रभात!",
    13: "शिक्षा ही वह सबसे शक्तिशाली हथियार है जिससे दुनिया को बदला जा सकता है। जय हिंद!",
    14: "ज्ञान का दान ही सबसे बड़ा दान है। आज पूरी निष्ठा से अपने दायित्व का निर्वहन करें!",
    15: "महीने का मध्य! अपनी उसी अटूट ऊर्जा और उत्साह के साथ बच्चों का मार्गदर्शन करते रहें।",
    16: "शिक्षकों के मार्गदर्शन के बिना सफलता का कोई भी मुकाम हासिल नहीं किया जा सकता।",
    17: "आपकी मेहनत हर दिन एक नए भारत की नींव रख रही है। आपका आज का दिन मंगलमय हो!",
    18: "शिक्षा केवल अक्षर ज्ञान नहीं, बल्कि चरित्र का निर्माण है। शुभ प्रभात!",
    19: "अनुशासन और प्रेम का संतुलन ही एक आदर्श शिक्षक का आभूषण है। आपका स्वागत है!",
    20: "आपकी दी गई सीख बच्चों के जीवन भर काम आएगी। पूरे उत्साह के साथ कार्य प्रारंभ करें!",
    21: "विद्या ही परम धन है और आप उस धन के संरक्षक हैं। आपका दिन ऊर्जा से भरपूर रहे!",
    22: "एक अच्छा शिक्षक एक प्रकाशस्तंभ की तरह है जो भटकते हुए जहाजों को राह दिखाता है।",
    23: "महान कार्य करने का एक ही तरीका है कि आप अपने काम से प्यार करें। शुभ प्रभात!",
    24: "ज्ञान की ज्योति कभी बुझती नहीं। आपकी लगन से बच्चों का जीवन हमेशा जगमगाएगा।",
    25: "बच्चों के सपनों को पंख देने के इस पावन कार्य में आपका पुनः हार्दिक स्वागत है!",
    26: "हर बच्चा एक खास प्रतिभा लेकर आता है, उसे पहचानने का हुनर आपके पास है।",
    27: "सफलता का कोई संक्षिप्त रास्ता नहीं होता, आपकी निरंतर मेहनत ही इसका प्रमाण है!",
    28: "शिक्षक वह सीढ़ी है जो खुद वहीं रहती है, पर दूसरों को ऊंचाइयों पर पहुंचा देती है।",
    29: "आपकी निष्ठा और समर्पण ही इस विद्यालय की असली ताकत है। शुभ प्रभात!",
    30: "सिखाने की कला ही एक शिक्षक को महान बनाती है। आज फिर कुछ नया रचें!",
    31: "महीने का अंतिम दिन! आपके अथक प्रयासों से इस महीने कई नए अध्याय लिखे गए हैं।"
};

// 🌺 1 से 31 तारीख के सायंकालीन आभार संदेश (OUT-TIME QUOTES)
const outQuotes = {
    1: "महीने के पहले दिन आपकी उत्कृष्ट सेवा और मेहनत के लिए धन्यवाद। विश्राम करें और कल पुनः मिलें!",
    2: "आज दिन भर बच्चों के भविष्य को संवारने में दिए गए योगदान के लिए आभार। आपकी शाम सुखद रहे!",
    3: "दिन भर की निष्ठापूर्ण अध्यापन सेवा के लिए विद्यालय परिवार आपका धन्यवाद करता है। शुभ संध्या!",
    4: "राष्ट्र निर्माण के इस पावन कार्य में आज की आपकी लगन अत्यंत सराहनीय रही। धन्यवाद!",
    5: "एक और सफल कार्य दिवस पूर्ण हुआ! आपके अमूल्य प्रयासों और मार्गदर्शन के लिए हार्दिक धन्यवाद।",
    6: "आज की आपकी मेहनत से कई बच्चों का जीवन समृद्ध हुआ है। विश्राम करें, शुभ संध्या!",
    7: "दिन भर की थकान के बाद अब शांतिपूर्ण विश्राम करें। आपके अमूल्य योगदान का आभार!",
    8: "आपकी निरंतर निष्ठा ही विद्यालय की प्रगति का आधार है। आज के समर्पण के लिए धन्यवाद!",
    9: "आज का कार्य दिवस सफलतापूर्वक संपन्न हुआ। आपकी लगन को JRD परिवार का नमन!",
    10: "बच्चों के उज्ज्वल भविष्य की नींव रखने के लिए धन्यवाद। आपकी शाम आनंदमय रहे!",
    11: "आज दिए गए ज्ञान और संस्कारों के लिए विद्यालय प्रबंधन आपका आभार व्यक्त करता है।",
    12: "मेहनत रंग लाती है! आज के आपके सराहनीय प्रयासों के लिए हार्दिक धन्यवाद। शुभ संध्या!",
    13: "दिन भर के उत्कृष्ट अध्यापन के लिए धन्यवाद। विश्राम करें और कल पुनः नई ऊर्जा से मिलें!",
    14: "ज्ञान के इस पावन यज्ञ में आज की आपकी आहुति के लिए धन्यवाद। आपका समय सुखद हो!",
    15: "मध्य महीने तक आपकी अटूट सेवा के लिए आभार! विश्राम करें और कल पुनः मिलें।",
    16: "आज का दिन बहुत ही फलदायी रहा। आपकी निरंतर मेहनत के लिए हार्दिक धन्यवाद!",
    17: "बच्चों को दिए गए आपके अनमोल समय और ज्ञान के लिए विद्यालय परिवार आभारी है।",
    18: "आज का कार्य दिवस पूर्ण हुआ। आपकी लगन और निष्ठा के लिए कोटि-कोटि धन्यवाद!",
    19: "शिक्षकों के समर्पण से ही विद्यालय का नाम रोशन होता है। आज के योगदान के लिए आभार!",
    20: "आपकी आज की मेहनत से बच्चों ने कुछ नया सीखा है। शुभ संध्या व शांतिपूर्ण रात्रि!",
    21: "दिन भर की उत्कृष्ट सेवा के लिए JRD परिवार आपका आभार व्यक्त करता है। विश्राम करें!",
    22: "शिक्षा के प्रति आपकी सच्ची निष्ठा को नमन! आज का कार्य दिवस सफलतापूर्वक पूर्ण हुआ।",
    23: "बच्चों के सर्वांगीण विकास में आज दिए गए आपके योगदान के लिए हार्दिक धन्यवाद!",
    24: "एक और प्रेरक दिन संपन्न हुआ! आपकी अटूट मेहनत के लिए धन्यवाद, शुभ संध्या!",
    25: "ज्ञान बांटने का आज का आपका सफर बहुत ही सराहनीय रहा। विश्राम करें!",
    26: "आपकी उपस्थिति और मार्गदर्शन ही बच्चों की असली ताकत है। आज के लिए धन्यवाद!",
    27: "दिन भर की थकान के बाद अब अपने परिवार के साथ सुखद समय बिताएं। आभार!",
    28: "आपकी निष्ठा से विद्यालय नित नई ऊंचाइयों को छू रहा है। आज की सेवा के लिए धन्यवाद!",
    29: "सफल कार्य दिवस की बधाई! आपके अमूल्य प्रयासों के लिए विद्यालय परिवार आभारी है।",
    30: "आज के समर्पित अध्यापन कार्य के लिए धन्यवाद। आपकी शाम सुखद और शांतिपूर्ण रहे!",
    31: "पूरे महीने आपकी अथक मेहनत और समर्पित सेवा के लिए JRD परिवार आपका हार्दिक आभार व्यक्त करता है!"
};
// 📖 1 से 31 तारीख के छात्र दैनिक प्रेरक विचार
const studentQuotes = {
    1: "परिश्रम ही सफलता की असली कुंजी है।",
    2: "विद्या ददाति विनयं, विनयाद् याति पात्रताम्।",
    3: "अनुशासन ही लक्ष्य और उपलब्धि के बीच का सेतु है।",
    4: "ज्ञान वह सबसे शक्तिशाली हथियार है जिससे दुनिया बदली जा सकती है।",
    5: "समय का सही सदुपयोग ही महानता की पहली सीढ़ी है।",
    6: "सच्ची शिक्षा वही है जो इंसान को विनम्र और समझदार बनाए।",
    7: "कठिन अभ्यास ही भविष्य को सरल और उज्ज्वल बनाता है।",
    8: "अच्छी आदतें और अच्छी पुस्तकें जीवन को संवारती हैं।",
    9: "हर दिन कुछ नया सीखना ही सच्ची प्रगति है।",
    10: "सफलता कोई मंजिल नहीं, यह एक सतत अभ्यास है।",
    11: "गुरु और माता-पिता का सम्मान ही उन्नति का आधार है।",
    12: "जिज्ञासा और एकाग्रता ज्ञान प्राप्ति के दो मुख्य नेत्र हैं।",
    13: "स्वच्छ विचार और मधुर वाणी विद्यार्थी के सच्चे आभूषण हैं।",
    14: "गलतियों से सीखकर आगे बढ़ना ही बुद्धिमानी है।",
    15: "आत्मविश्वास और दृढ़ संकल्प से हर लक्ष्य संभव है।",
    16: "शिक्षा केवल परीक्षा पास करना नहीं, जीवन जीने की कला है।",
    17: "धैर्य और निरंतर प्रयास से हर बाधा पार होती है।",
    18: "सकारात्मक सोच से कठिन कार्य भी आसान हो जाता है।",
    19: "बड़ों का आशीर्वाद और कठिन मेहनत ही विजय दिलाती है।",
    20: "नियमबद्ध जीवन ही सफलता की गारंटी है।",
    21: "ज्ञान बांटने से बढ़ता है, संकोच करने से नहीं।",
    22: "सच्चा विद्यार्थी वही है जो समय की कद्र करता है।",
    23: "सदा सत्य बोलें और अपने कर्तव्यों का निष्ठा से पालन करें।",
    24: "सपनों को सच करने के लिए नींद नहीं, लगन चाहिए।",
    25: "स्वाध्याय (खुद से पढ़ना) विद्यार्थी का सर्वोत्तम मित्र है।",
    26: "सदा विनम्र रहें, विद्या फलदार वृक्ष की तरह झुकना सिखाती है।",
    27: "साहस और ईमानदारी जीवन की सबसे बड़ी पूंजी है।",
    28: "जो समय पर जागता है, वही अपनी तकदीर बनाता है।",
    29: "उत्तम संस्कार ही उत्तम चरित्र का निर्माण करते हैं।",
    30: "लक्ष्य जितना बड़ा होगा, संघर्ष और सफलता उतनी ही शानदार होगी।",
    31: "ईश्वर में विश्वास और कर्म पर निष्ठा ही विजय का मार्ग है।"
};
// ⚠️ 1 से 31 तारीख के अनुपस्थिति (ABSENT) विशेष अनुशासन एवं नियमितता विचार
const absentQuotes = {
    1: "नियमितता ही सफलता की नींव है, एक भी दिन का अभाव प्रगति को धीमा कर देता है।",
    2: "समय का एक-एक पल अनमोल है, छूटा हुआ पाठ दोबारा उसी ऊर्जा से नहीं मिलता।",
    3: "अनुशासन और दैनिक उपस्थिति से ही विद्यार्थी का भविष्य उज्ज्वल बनता है।",
    4: "ज्ञान की निरंतरता ही परीक्षा में सर्वोच्च परिणाम दिलाती है।",
    5: "कठिन परिश्रम और नियमित विद्यालय जाना ही सफलता का मूल मंत्र है।",
    6: "शिक्षा का दीप तभी जलता रहता है जब विद्यार्थी प्रतिदिन कक्षा से जुड़े।",
    7: "एक दिन का विश्राम भी अध्ययन की लय को तोड़ सकता है, सदैव नियमित रहें।",
    8: "लक्ष्य तक वही पहुंचता है जो हर परिस्थिति में अपने कर्तव्य पथ पर अडिग रहे।",
    9: "दैनिक कक्षा में उपस्थित रहना ही उत्तम संस्कारों की पहली पहचान है।",
    10: "सफलता का कोई शार्टकट नहीं होता, दैनिक अध्ययन ही विजय का मार्ग है।",
    11: "गुरु का सानिध्य और दैनिक मार्गदर्शन विद्यार्थी को महान बनाता है।",
    12: "समय का सम्मान करें, क्योंकि बीता हुआ समय कभी वापस नहीं आता।",
    13: "नियमित अभ्यास से कठिन से कठिन विषय भी सरल हो जाता है।",
    14: "प्रतिदिन कुछ नया सीखना ही जीवन में निरंतर आगे बढ़ने का रहस्य है।",
    15: "आलस्य ज्ञान का सबसे बड़ा शत्रु है, नियमित उपस्थिति से इसे परास्त करें।",
    16: "विद्या रूपी धन को पाने के लिए प्रतिदिन विद्यालय रूपी मंदिर आना आवश्यक है।",
    17: "दृढ़ संकल्प और नियमित उपस्थिति से हर बड़ी मंजिल पाई जा सकती है।",
    18: "छूटी हुई कक्षा केवल पाठ का नुकसान नहीं, बल्कि समय का भी नुकसान है।",
    19: "अपने सपनों को सच करने के लिए हर दिन पूरी लगन से कक्षा में जुड़ें।",
    20: "नियमबद्ध जीवन और नियमित अध्ययन ही विद्यार्थी का असली आभूषण है।",
    21: "प्रतिदिन का थोड़ा सा प्रयास भविष्य में विशाल सफलता का रूप लेता है।",
    22: "शिक्षा एक तपस्या है, और दैनिक उपस्थिति इस तपस्या का मुख्य नियम है।",
    23: "सच्चा विद्यार्थी वही है जो विषम परिस्थितियों में भी पढ़ाई को प्राथमिकता दे।",
    24: "आज का किया गया परिश्रम ही कल की स्वर्णिम सफलता तय करता है।",
    25: "लगातार सीखने की ललक ही आपको भीड़ से अलग और उत्कृष्ट बनाती है।",
    26: "कक्षा में बिताया हर मिनट भविष्य के निर्माण में एक ईंट की तरह जुड़ता है।",
    27: "नियमित अध्ययन से ही बुद्धि तीव्र और आत्मविश्वास मजबूत होता है।",
    28: "अनुशासन ही वह शक्ति है जो साधारण विद्यार्थी को असाधारण बनाती है।",
    29: "अपने कर्तव्यों के प्रति निष्ठा ही आपको जीवन में सर्वोच्च मुकाम दिलाएगी।",
    30: "सफलता उन्हीं को मिलती है जो हर दिन अपनी उपस्थिति दर्ज कराते हैं।",
    31: "महीने का समापन! नए संकल्प के साथ आने वाले दिनों में शत-प्रतिशत उपस्थिति का लक्ष्य रखें।"
};
// 🏖️ 1 से 31 तारीख के अवकाश (LEAVE) विशेष प्रेरणादायी विचार
const leaveQuotes = {
    1: "स्वास्थ्य और विश्राम भी जीवन की ऊर्जा को बनाए रखने के लिए आवश्यक है।",
    2: "अवकाश के समय में भी स्वाध्याय की निरंतरता बनाए रखें।",
    3: "समय का सदुपयोग करते हुए छूटे हुए अध्ययन को शीघ्र पूर्ण करें।",
    4: "विश्राम के बाद नई ऊर्जा और उत्साह के साथ अध्ययन में पुनः जुटें।",
    5: "अनुशासन प्रिय विद्यार्थी अवकाश के दिनों में भी अपनी दिनचर्या संतुलित रखते हैं।",
    6: "घर पर रहकर भी अच्छी पुस्तकें पढ़ना ज्ञानवर्धन का श्रेष्ठ साधन है।",
    7: "अवकाश अवधि में भी स्वाध्याय को अपना सबसे अच्छा मित्र बनाएं।",
    8: "स्वास्थ्य लाभ लें और विद्यालय लौटने पर पूरी लगन से पढ़ाई करें।",
    9: "समय अनमोल है, अवकाश के दौरान भी कुछ नया सीखने का प्रयास करें।",
    10: "दैनिक अभ्यास से ही ज्ञान स्थिर रहता है, घर पर निरंतर दोहराव करें।",
    11: "विश्राम के उपरांत दोगुनी ऊर्जा से विद्यालय में अपनी उपस्थिति दर्ज कराएं।",
    12: "अवकाश का सदुपयोग स्वाध्याय और रचनात्मक कार्यों में करें।",
    13: "नियमित अध्ययन की आदत कभी न छोड़ें, चाहे विद्यालय में हों या घर पर।",
    14: "ज्ञानार्जन एक सतत प्रक्रिया है, जो घर पर भी निरंतर चलती रहनी चाहिए।",
    15: "शीघ्र स्वस्थ होकर विद्यालय आएं, आपकी शिक्षा हमारे लिए सर्वोपरि है।",
    16: "समय का उचित प्रबंधन ही विद्यार्थी को हमेशा आगे रखता है।",
    17: "अवकाश के उपरांत अपने सहपाठियों और शिक्षकों से संपर्क कर पाठ्य सामग्री पूरी करें।",
    18: "स्वास्थ्य की देखभाल पहली प्राथमिकता है, पूर्ण स्वस्थ होकर अध्ययन में जुटें।",
    19: "घर पर रहकर भी विद्यालय के गृहकार्य और पाठों की पुनरावृत्ति करें।",
    20: "संस्कार और अनुशासन अवकाश के दिनों में भी विद्यार्थी के आचरण में दिखते हैं।",
    21: "विश्राम के क्षणों में अपने लक्ष्यों और योजनाओं पर विचार करें।",
    22: "स्वाध्याय से आत्मविश्वास बढ़ता है, अवकाश का सदुपयोग करें।",
    23: "अपने स्वास्थ्य का ध्यान रखें और विद्यालय से निरंतर जुड़े रहें।",
    24: "समय का सम्मान करने वाला विद्यार्थी हर परिस्थिति में आगे रहता है।",
    25: "अवकाश के दिनों में की गई पढ़ाई परीक्षा के समय अत्यधिक सहायक सिद्ध होती है।",
    26: "शुभकामनाएं कि आप शीघ्र पुनः विद्यालय में अपनी उपस्थिति दर्ज कराएं।",
    27: "सकारात्मक सोच और स्वाध्याय से हर दिन को उपयोगी बनाएं।",
    28: "अनुशासन और नियमबद्धता विद्यार्थी जीवन का स्थायी आभूषण है।",
    29: "विश्राम पूर्ण कर पुनः नई उमंग के साथ अपनी कक्षा में लौटें।",
    30: "सदा सीखते रहने की ललक ही आपको सर्वश्रेष्ठ बनाती है।",
    31: "माह के अंत में नए संकल्प लें कि आगामी माह में शत-प्रतिशत उपस्थिति रहेगी।"
};
// 🛡️ सुरक्षित और साफ टेक्स्ट निष्कर्षण
function safePdfText(str, fallback = 'N/A') {
    if (!str || str === 'undefined' || str === 'null') return fallback;
    let clean = String(str).replace(/[^\x20-\x7E]/g, '').trim();
    return clean.length > 0 ? clean : fallback;
}

function calculateDynamicDue(student) {
    const monthlyFee = parseFloat(student.monthly_fee || student.tuition_fee || 0);
    const studentType = String(student.type || student.student_type || 'REGULAR').toUpperCase();
    const oldDue = parseFloat(student.old_due || 0);
    const totalPaid = parseFloat(student.total_paid || student.paid || 0);

    const currentMonth = new Date().getMonth() + 1;
    let elapsedMonths = (currentMonth >= 4) ? (currentMonth - 3) : (currentMonth + 9);

    let actualMonthlyFee = (studentType === 'RTE') ? 0 : monthlyFee;
    let expectedTillMonth = actualMonthlyFee * elapsedMonths;
    let currentDue = Math.max(0, expectedTillMonth - totalPaid);
    let grandTotalDue = currentDue + oldDue;

    return { elapsedMonths, expectedTillMonth, currentDue, oldDue, grandTotalDue };
}

const LID_MAP_FILE = path.join(__dirname, 'lid_phone_map.json');
let lidPhoneMap = {};

function loadLidPhoneMap() {
    try {
        if (fs.existsSync(LID_MAP_FILE)) {
            lidPhoneMap = JSON.parse(fs.readFileSync(LID_MAP_FILE, 'utf8')) || {};
            console.log(`📇 LID मैपिंग कैश लोड हुआ (${Object.keys(lidPhoneMap).length} एंट्री)`);
        }
    } catch (e) {
        lidPhoneMap = {};
    }
}

function saveLidPhoneMapping(lidJid, phone) {
    try {
        if (!lidJid || !phone || lidPhoneMap[lidJid] === phone) return;
        lidPhoneMap[lidJid] = phone;
        fs.writeFileSync(LID_MAP_FILE, JSON.stringify(lidPhoneMap, null, 2));
        console.log(`📇 नई LID मैपिंग याद रखी: ${lidJid} → ${phone}`);
    } catch (e) {}
}

loadLidPhoneMap();

const app = express();
app.set('trust proxy', 1);
const BOOK_ORIGINS = [
  'https://jrdschool.online',
  'https://www.jrdschool.online',
  'https://jrdschool.in',
  'https://www.jrdschool.in'
];
const bookHits = new Map();

app.use((req, res, next) => {
  if (!req.path.startsWith('/api/book-')) return next();
  const o = req.get('origin');
  if (o && BOOK_ORIGINS.includes(o)) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);

 const isAudioReq = req.path === '/api/book-tts'
    || req.path === '/api/book-sentence-audio'
    || req.path === '/api/book-translate'
    || req.path === '/api/book-translate-batch'
    || req.path === '/api/book-pronounce'
    || req.path.startsWith('/api/book-audio-file/');
  const limit = isAudioReq ? 400 : 40;
  const k = req.ip + req.path;
  const now = Date.now();
  const r = bookHits.get(k) || { n: 0, t: now };
  if (now - r.t > 60000) { r.n = 0; r.t = now; }
  r.n++;
  bookHits.set(k, r);
  if (r.n > limit) return res.status(429).json({ status: 'ERROR', message: 'Too many requests' });
  next();
});
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

const BOT_API_KEY = (process.env.BOT_API_KEY || '').trim();
const PUBLIC_PATHS = new Set(['/', '/pay']);
const BROWSER_ADMIN_PATHS = new Set(['/qr', '/reset-qr', '/queue-status', '/clear-lid-cache']);

app.use((req, res, next) => {
    if (PUBLIC_PATHS.has(req.path)) return next();

    let key = (req.get('x-bot-key') || '').trim();
    if (!key && req.method === 'GET' && BROWSER_ADMIN_PATHS.has(req.path)) {
        key = String(req.query.key || '').trim();
    }
if (req.path.startsWith('/api/book-')) return next();
    const a = Buffer.from(key);
    const b = Buffer.from(BOT_API_KEY);
    if (!BOT_API_KEY || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(401).json({ status: 'error', message: 'Unauthorized' });
    }
    next();
});
// 🚀 Google Sheet Bridge Route
app.post('/sync-to-sheet', async (req, res) => {
    try {
        const payload = req.body || {};
        if (Object.keys(payload).length === 0) {
            return res.status(400).json({ status: "ERROR", message: "No data received" });
        }

        const response = await axios.post(GOOGLE_SCRIPT_URL, payload, {
            headers: { "Content-Type": "application/json" },
            timeout: 15000
        });

        return res.status(200).json({
            status: "SUCCESS",
            message: "Synced to Google Sheet via Railway",
            data: response.data
        });
    } catch (error) {
        console.error("❌ Sync Error:", error.message);
        return res.status(500).json({
            status: "ERROR",
            message: error.message
        });
    }
});
const messageCache = new Map();
const pausedChats = new Map(); // ⏸️ STOP किए गए नंबरों का अस्थायी लॉक
const GROQ_API_KEY = (process.env.GROQ_API_KEY || "").trim();
const GROQ_STT_MODEL = (process.env.GROQ_STT_MODEL || "whisper-large-v3-turbo").trim();
const GROQ_MODELS = [(process.env.GROQ_MODEL || "llama-3.3-70b-versatile").trim()]    
    .filter((m, i, a) => m && a.indexOf(m) === i);

const AI_GROUP_FILE = path.join(__dirname, 'ai_group_jid.json');
let aiGroupJid = (process.env.AI_GROUP_JID || '').trim();
try {
    if (!aiGroupJid && fs.existsSync(AI_GROUP_FILE)) {
        aiGroupJid = JSON.parse(fs.readFileSync(AI_GROUP_FILE, 'utf8')).jid || '';
    }
} catch (e) {}

const botSentIds = new Set();
let isAiBusy = false; // 🛡️ Anti-Loop & Anti-Race लॉक
let aiChatHistory = []; // केवल साफ़ टेक्स्ट हिस्ट्री

async function sendAiBoxReply(jid, payload) {
    if (!sock || !isBotReady) return;
    const sent = await sock.sendMessage(jid, payload);
    if (sent?.key?.id) {
        botSentIds.add(sent.key.id);
        if (botSentIds.size > 200) botSentIds.delete(botSentIds.values().next().value);
    }
}
const AI_SHARED_SECRET = (process.env.AI_SHARED_SECRET || '').trim();
const ADMIN_OWNER_PHONE = (process.env.ADMIN_OWNER_PHONE || '9792649799').replace(/[^0-9]/g, '').slice(-10);
const PHP_API_BASE_URL = (process.env.PHP_API_BASE_URL || 'https://jrdschool.online').replace(/\/+$/, '');

async function callSecurePhpApi(endpointFile, payloadObj) {
    if (!AI_SHARED_SECRET) throw new Error('AI_SHARED_SECRET set nahi hai');
    const rawBody = JSON.stringify(payloadObj || {});
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = crypto.randomBytes(16).toString('hex');
    const sig = crypto.createHmac('sha256', AI_SHARED_SECRET)
        .update(`${ts}.${nonce}.${rawBody}`)
        .digest('hex');

    const res = await axios.post(`${PHP_API_BASE_URL}/${endpointFile}`, rawBody, {
        headers: {
            'Content-Type': 'application/json',
            'X-JRD-Timestamp': ts,
            'X-JRD-Nonce': nonce,
            'X-JRD-Signature': sig
        },
        timeout: 20000
    });
    return res.data;
}

async function isAuthorizedAdminAiMsg(jid, msg) {
    if (!aiGroupJid || jid !== aiGroupJid) return false;

    const m = msg.message || {};
    const ctx = m.extendedTextMessage?.contextInfo || m.audioMessage?.contextInfo || m.documentMessage?.contextInfo;
    if (ctx?.isForwarded || (ctx?.forwardingScore && ctx.forwardingScore > 0)) return false;

    if (msg.key.fromMe) return true;
    const senderPh = await extractGuardianPhone(jid, msg);
    return senderPh === ADMIN_OWNER_PHONE;
}
// ⏳ 2-STEP CONFIRMATION STATE (4 मिनट में ऑटो-एक्सपायर + One-Time Execution)
let pendingAiProposal = null;
const PROPOSAL_TTL_MS = 4 * 60 * 1000;

function setPendingProposal(proposal) {
    pendingAiProposal = {
        ...proposal,
        id: crypto.randomBytes(8).toString('hex'),
        expiresAt: Date.now() + PROPOSAL_TTL_MS,
        consumed: false
    };
    return pendingAiProposal;
}

function getActiveProposal() {
    if (!pendingAiProposal) return null;
    if (pendingAiProposal.consumed || Date.now() > pendingAiProposal.expiresAt) {
        pendingAiProposal = null;
        return null;
    }
    return pendingAiProposal;
}

function clearPendingProposal() {
    pendingAiProposal = null;
}
// 📄 PERSISTENT GROUP PDF HOLDER (Disk-Backed: सर्वर रीस्टार्ट पर भी PDF सुरक्षित रहेगी)
const GROUP_PDF_META_FILE = path.join(__dirname, 'pending_group_pdf.json');
const GROUP_PDF_DIR = path.join(__dirname, 'staged_pdfs');
if (!fs.existsSync(GROUP_PDF_DIR)) fs.mkdirSync(GROUP_PDF_DIR, { recursive: true });

let pendingGroupPdf = null;
const GROUP_PDF_TTL_MS = 30 * 60 * 1000; // 30 मिनट तक सुरक्षित

function loadGroupPdfFromDisk() {
    try {
        if (fs.existsSync(GROUP_PDF_META_FILE)) {
            const meta = JSON.parse(fs.readFileSync(GROUP_PDF_META_FILE, 'utf8'));
            if (meta && meta.filePath && fs.existsSync(meta.filePath) && Date.now() < meta.expiresAt) {
                pendingGroupPdf = meta;
            } else {
                try { fs.unlinkSync(GROUP_PDF_META_FILE); } catch (e) {}
            }
        }
    } catch (e) {}
}
loadGroupPdfFromDisk();

function setGroupPdf(pdfInfo) {
    if (pendingGroupPdf?.filePath && pendingGroupPdf.filePath !== pdfInfo.filePath) {
        try { if (fs.existsSync(pendingGroupPdf.filePath)) fs.unlinkSync(pendingGroupPdf.filePath); } catch (e) {}
    }
    pendingGroupPdf = {
        ...pdfInfo,
        expiresAt: Date.now() + GROUP_PDF_TTL_MS
    };
    try { fs.writeFileSync(GROUP_PDF_META_FILE, JSON.stringify(pendingGroupPdf)); } catch (e) {}
    return pendingGroupPdf;
}

function getGroupPdf() {
    if (!pendingGroupPdf) loadGroupPdfFromDisk();
    if (!pendingGroupPdf) return null;
    if (Date.now() > pendingGroupPdf.expiresAt || !fs.existsSync(pendingGroupPdf.filePath)) {
        clearGroupPdf();
        return null;
    }
    return pendingGroupPdf;
}

function clearGroupPdf() {
    if (pendingGroupPdf?.filePath) {
        try { if (fs.existsSync(pendingGroupPdf.filePath)) fs.unlinkSync(pendingGroupPdf.filePath); } catch (e) {}
    }
    try { if (fs.existsSync(GROUP_PDF_META_FILE)) fs.unlinkSync(GROUP_PDF_META_FILE); } catch (e) {}
    pendingGroupPdf = null;
}
async function executePendingProposal() {
    const prop = getActiveProposal();
    if (!prop) {
        return "⚠️ सर, अभी कोई सक्रिय पेंडिंग प्रस्ताव नहीं है (या 4 मिनट की समय-सीमा समाप्त हो चुकी है)। कृपया दोबारा आदेश दें।";
    }
    prop.consumed = true;
    clearPendingProposal();

    if (prop.kind === 'FEE_PAYMENT') {
        const res = await callSecurePhpApi('ai_gateway.php', {
            action: 'ai_fee_commit',
            sender_phone: ADMIN_OWNER_PHONE,
            engine_action: prop.engine_action,
            commit_payload: prop.commit_payload
        });
        if (res.status !== 'SUCCESS') {
            return `❌ फीस जमा करने में त्रुटि आई: ${res.message || 'Unknown error'}`;
        }
        return `✅ *फीस सफलतापूर्वक जमा (PAID) हो गई है!*\n━━━━━━━━━━━━━━━━━━━━━━━\n👤 *छात्र:* *${res.student}* (${res.class_name})\n📅 *सत्र:* ${res.session}\n🧾 *रसीद नं.:* \`${res.receipt_id}\`\n💰 *जमा राशि:* *₹${res.paid_amount}/-*\n📋 *विवरण:*\n${res.details}\n━━━━━━━━━━━━━━━━━━━━━━━\n_MySQL, Google Sheet और गार्जियन रसीद अलर्ट अपडेट हो चुके हैं।_`;
    }
if (prop.kind === 'ATTENDANCE') {
        const res = await callSecurePhpApi('ai_gateway.php', {
            action: 'ai_attendance_commit',
            sender_phone: ADMIN_OWNER_PHONE,
            php_endpoint: prop.php_endpoint,
            commit_payload: prop.commit_payload
        });
        if (res.status !== 'SUCCESS') {
            return `❌ अटेंडेंस दर्ज करने में त्रुटि आई: ${res.message || 'Unknown error'}`;
        }
        return `✅ *अटेंडेंस सफलतापूर्वक दर्ज (SAVED) हो गई है!*\n━━━━━━━━━━━━━━━━━━━━━━━\n${res.message}\n_MySQL व Google Sheet अपडेट हो चुके हैं; गार्जियन/टीचर के नियमित SMS/नोटिफिकेशन अपने मौजूदा सिस्टम से चलेंगे।_`;
    }
    if (prop.kind === 'BROADCAST_PDF') {
        const recipients = Array.isArray(prop.recipients) ? prop.recipients : [];
        if (recipients.length === 0) {
            return "⚠️ कोई वैध प्राप्तकर्ता नंबर नहीं मिला।";
        }
        if (!prop.filePath || !fs.existsSync(prop.filePath)) {
            return "⚠️ PDF फ़ाइल अस्थायी रूप से उपलब्ध नहीं है (या एक्सपायर हो गई)। कृपया ग्रुप में दोबारा PDF भेजें।";
        }

        const fileName = prop.fileName || 'JRD_Document.pdf';
        const caption = prop.caption || `🏫 *J.R.D. PUBLIC SCHOOL, मरुई*\n📄 *${fileName}*`;

        // PDF की स्थायी कॉपी, ताकि कतार पूरी होने तक फ़ाइल बनी रहे
        fs.mkdirSync(BROADCAST_DIR, { recursive: true });
        const storedPath = path.join(BROADCAST_DIR, `bc_${Date.now()}.pdf`);
        fs.copyFileSync(prop.filePath, storedPath);

        let queued = 0;
        for (const r of recipients) {
            if (!normalizeIndianPhone(r.phone)) continue;
            messageQueue.push({ number: r.phone, type: 'BROADCAST_FILE', filePath: storedPath, fileName, caption, name: r.name || '' });
            queued++;
        }
        saveQueueToDisk();
        clearGroupPdf();
        processQueue();
        return `📄 *PDF ब्रॉडकास्ट कतार में लग गया है!*\n━━━━━━━━━━━━━━━━━━━━━━━\n📌 *फ़ाइल:* \`${fileName}\`\n🎯 *लक्ष्य:* ${prop.targetLabel}\n👥 *कुल प्राप्तकर्ता:* ${queued}\n_संदेश रुक-रुक कर भेजे जाएँगे।_`;
    }
    if (prop.kind === 'BROADCAST_TEXT') {
        const recipients = Array.isArray(prop.recipients) ? prop.recipients : [];
        if (recipients.length === 0) {
            return "⚠️ कोई वैध प्राप्तकर्ता नंबर नहीं मिला।";
        }
        for (const r of recipients) {
            messageQueue.push({
                number: r.phone,
                message: prop.formattedMessage,
                rawText: prop.formattedMessage,
                type: 'CUSTOM_TEXT',
                msgType: 'CUSTOM_TEXT',
                isCustomText: true,
                name: r.name || prop.targetLabel,
                qrUrl: '',
                upiLink: '',
                voiceText: ''
            });
        }
        saveQueueToDisk();
        processQueue();
        return `✅ *संदेश कतार (Anti-Ban Queue) में लग गया है!*\n━━━━━━━━━━━━━━━━━━━━━━━\n🎯 *लक्ष्य:* ${prop.targetLabel}\n👥 *कुल प्राप्तकर्ता:* ${recipients.length}\n⏳ _सभी को सुरक्षित अंतराल से संदेश पहुँच जाएगा।_`;
    }
    return "⚠️ अज्ञात प्रस्ताव प्रकार।";
}
const AI_TOOLS = [
    {
        type: "function",
        function: {
            name: "search_student",
            description: "Search student profile, enrolment, father name, phone, paid fee and due fee by name or enrolment number.",
            parameters: {
                type: "object",
                properties: {
                    query: { type: "string", description: "Student name or enrolment number" },
                    class_name: { type: "string", description: "Optional class filter e.g. 8, 10, LKG" }
                },
                required: ["query"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "get_fee_defaulters",
            description: "Get list of top fee defaulters in a class or whole school.",
            parameters: {
                type: "object",
                properties: { class_name: { type: "string", description: "Optional class filter" } }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "get_teacher_attendance",
            description: "Check today's teacher attendance or a specific teacher's recent attendance/absence.",
            parameters: {
                type: "object",
                properties: { teacher_name: { type: "string", description: "Optional teacher name" } }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "send_fee_reminder_to_guardian",
            description: "Queue a WhatsApp fee reminder (Voice + QR) to a student's guardian. Only call when admin explicitly asks to send reminder.",
            parameters: {
                type: "object",
                properties: {
                    student_name: { type: "string" },
                    class_name: { type: "string" },
                    enrolment: { type: "string" },
                    phone: { type: "string" },
                    grand_due: { type: "number" }
                },
                required: ["student_name", "phone", "grand_due"]
            }
        }
    },
   {
        type: "function",
        function: {
            name: "get_bot_status",
            description: "Get live WhatsApp bot queue status, pending count and failed alerts.",
            parameters: { type: "object", properties: {} }
        }
    },
    {
        type: "function",
        function: {
            name: "get_teacher_salary",
            description: "Get teacher monthly attendance summary (present/absent/leave) and calculated salary for a specific teacher or all teachers.",
            parameters: {
                type: "object",
                properties: {
                    teacher_name: { type: "string", description: "Optional teacher name in English" },
                    month: { type: "number", description: "Optional month number 1-12" },
                    year: { type: "number", description: "Optional 4-digit year e.g. 2026" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "get_fee_collection",
            description: "Get total fee collected today, on a specific date, in a month, or full session along with recent receipts.",
            parameters: {
                type: "object",
                properties: {
                    mode: { type: "string", description: "'today', 'date', 'month', or 'session'" },
                    date: { type: "string", description: "Optional date in yyyy-MM-dd format" },
                    month: { type: "number", description: "Optional month 1-12" },
                    year: { type: "number", description: "Optional year" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "get_student_attendance",
            description: "Get today's student attendance summary, absent student list (whole school or class-wise), or a specific student's attendance history.",
            parameters: {
                type: "object",
                properties: {
                    student_name: { type: "string", description: "Optional student name in English or enrolment" },
                    class_name: { type: "string", description: "Optional class filter e.g. 8, 10, LKG" },
                    date: { type: "string", description: "Optional date yyyy-MM-dd" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "get_fee_structure",
            description: "Get approved school fee structure (monthly tuition, admission, exam fees) for a class or all classes.",
            parameters: {
                type: "object",
                properties: { class_name: { type: "string", description: "Optional class name e.g. 8, 10, LKG" } }
            }
        }
    },
  {
        type: "function",
        function: {
            name: "get_school_summary",
            description: "Get overall school dashboard: total students, class-wise student count, total pending dues, defaulters count, today's fee collection, and today's student attendance.",
            parameters: { type: "object", properties: {} }
        }
    }, // 👈 यहाँ कॉमा (,) ज़रूर लगाएँ
    {
        type: "function",
        function: {
            name: "prepare_fee_payment",
            description: "Check student fee structure, calculate exact month-wise/academic fee amounts and prior unpaid arrears, and create a pending confirmation preview. NEVER saves to database without user confirmation.",
            parameters: {
                type: "object",
                properties: {
                    student_query: { type: "string", description: "Student name in English or enrolment ID" },
                    class_name: { type: "string", description: "Optional class name e.g. 9, 10, LKG" },
                    months: {
                        type: "array",
                        items: { type: "string" },
                        description: "Requested month codes e.g. ['APR', 'MAY']"
                    },
                    academic_heads: {
                        type: "array",
                        items: { type: "string" },
                        description: "Optional academic fee keys: reg, adm, chg, exh, exa, prc, brd, adc"
                    },
                    lump_sum_amount: { type: "number", description: "Optional lump sum rupee amount if user gave amount instead of months" },
                    pay_mode: { type: "string", enum: ["SELECTIVE", "FIFO", "AUTO"], description: "SELECTIVE for specific months only (Pay Now), FIFO for oldest-first allocation (Z-Engine), AUTO to detect" }
                },
                required: ["student_query"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "confirm_fee_payment",
            description: "Execute and save the already-prepared pending fee payment proposal ONLY after admin explicitly says yes/confirm.",
            parameters: { type: "object", properties: {} }
        }
    },
    {
        type: "function",
        function: {
            name: "prepare_attendance",
            description: "Prepare a preview for marking student attendance (individual or whole class with exceptions) or teacher attendance (PRESENT, ABSENT, IN, OUT). Never writes to DB before confirmation.",
            parameters: {
                type: "object",
                properties: {
                    target_type: { type: "string", enum: ["STUDENT", "TEACHER"] },
                    date: { type: "string", description: "Optional YYYY-MM-DD date, defaults to today" },
                    teacher_query: { type: "string", description: "Teacher name in English or teacher_id when target_type is TEACHER" },
                    status: { type: "string", description: "For TEACHER: PRESENT, ABSENT, IN, or OUT" },
                    class_name: { type: "string", description: "For STUDENT: class name e.g. 5, 9, LKG" },
                    default_status: { type: "string", description: "Optional 'P' or 'A' when marking entire class except specific students" },
                    entries: {
                        type: "array",
                        description: "List of specific students and their status ('P', 'A', or 'L')",
                        items: {
                            type: "object",
                            properties: {
                                query: { type: "string", description: "Student name in English or enrolment" },
                                status: { type: "string", enum: ["P", "A", "L"] }
                            },
                            required: ["query", "status"]
                        }
                    }
                },
                required: ["target_type"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "confirm_attendance",
            description: "Commit and save the already-prepared attendance proposal ONLY after admin says yes/confirm.",
            parameters: { type: "object", properties: {} }
        }
    },
    {
        type: "function",
        function: {
            name: "prepare_pdf_broadcast",
            description: "Prepare a preview to forward the recently uploaded group PDF to a specific class of students/guardians or all teachers. Never sends without confirmation.",
            parameters: {
                type: "object",
                properties: {
                    target_type: { type: "string", enum: ["STUDENTS", "TEACHERS"] },
                    class_name: { type: "string", description: "Class name when target_type is STUDENTS e.g. 6, 8, 10, LKG" },
                    caption: { type: "string", description: "Optional caption text to send with the PDF" }
                },
                required: ["target_type"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "prepare_text_broadcast",
            description: "Prepare a formatted school notice/SMS preview for a single student's guardian, a full class, or all teachers. Never sends without admin confirmation.",
            parameters: {
                type: "object",
                properties: {
                    target_type: {
                        type: "string",
                        enum: ["SINGLE_STUDENT", "CLASS_STUDENTS", "ALL_TEACHERS"],
                        description: "SINGLE_STUDENT for one guardian, CLASS_STUDENTS for whole class, ALL_TEACHERS for staff"
                    },
                    student_query: { type: "string", description: "Student name in English or enrolment (for SINGLE_STUDENT)" },
                    class_name: { type: "string", description: "Class name e.g. 5, 8, 10, LKG" },
                    title: { type: "string", description: "Short heading e.g. आवश्यक सूचना, अवकाश सूचना, PTM सूचना" },
                    message_body: { type: "string", description: "Main message content in clean Hindi" }
                },
                required: ["target_type", "message_body"]
            }
        }
    }
];
async function runAiTool(name, args) {
    try {
        if (name === 'search_student') {
            return await callSecurePhpApi('ai_gateway.php', {
                action: 'ai_fee_inquiry',
                sender_phone: ADMIN_OWNER_PHONE,
                student_query: args.query || '',
                class_name: args.class_name || ''
            });
        }
        if (name === 'get_fee_defaulters') {
            const url = `${GOOGLE_SCRIPT_URL}?action=admin_ai_query&type=defaulters&token=${GAS_TOKEN}&cls=${encodeURIComponent(args.class_name || '')}`;
            return (await axios.get(url, { timeout: 15000 })).data;
        }
        if (name === 'get_teacher_attendance') {
            const url = `${GOOGLE_SCRIPT_URL}?action=admin_ai_query&type=teacher_attendance&token=${GAS_TOKEN}&q=${encodeURIComponent(args.teacher_name || '')}`;
            return (await axios.get(url, { timeout: 15000 })).data;
        }
       if (name === 'get_bot_status') {
            return { bot_ready: isBotReady, pending_queue: messageQueue.length, failed_count: failedAlertsLog.length };
        }
        if (name === 'get_teacher_salary') {
            const url = `${GOOGLE_SCRIPT_URL}?action=admin_ai_query&type=teacher_salary&token=${GAS_TOKEN}&q=${encodeURIComponent(args.teacher_name || '')}&month=${args.month || ''}&year=${args.year || ''}`;
            return (await axios.get(url, { timeout: 15000 })).data;
        }
        if (name === 'get_fee_collection') {
            const url = `${GOOGLE_SCRIPT_URL}?action=admin_ai_query&type=fee_collection&token=${GAS_TOKEN}&mode=${encodeURIComponent(args.mode || 'today')}&date=${encodeURIComponent(args.date || '')}&month=${args.month || ''}&year=${args.year || ''}`;
            return (await axios.get(url, { timeout: 15000 })).data;
        }
        if (name === 'get_student_attendance') {
            const url = `${GOOGLE_SCRIPT_URL}?action=admin_ai_query&type=student_attendance&token=${GAS_TOKEN}&q=${encodeURIComponent(args.student_name || '')}&cls=${encodeURIComponent(args.class_name || '')}&date=${encodeURIComponent(args.date || '')}`;
            return (await axios.get(url, { timeout: 15000 })).data;
        }
        if (name === 'get_fee_structure') {
            const url = `${GOOGLE_SCRIPT_URL}?action=admin_ai_query&type=fee_structure&token=${GAS_TOKEN}&cls=${encodeURIComponent(args.class_name || '')}`;
            return (await axios.get(url, { timeout: 15000 })).data;
        }
        if (name === 'get_school_summary') {
            const url = `${GOOGLE_SCRIPT_URL}?action=admin_ai_query&type=school_summary&token=${GAS_TOKEN}`;
            return (await axios.get(url, { timeout: 15000 })).data;
        }
        if (name === 'send_fee_reminder_to_guardian') {
            const dueAmt = Math.round(Number(args.grand_due) || 0);
            if (dueAmt <= 0) return { status: 'skipped', message: 'बकाया राशि 0 है, रिमाइंडर नहीं भेजा गया।' };
            const gPhone = normalizeIndianPhone(args.phone);
            if (!gPhone) return { status: 'error', message: 'अमान्य गार्जियन मोबाइल नंबर' };
            const payAssets = buildGuardianPaymentAssets({ enrolment: args.enrolment, name: args.student_name, grand_due: dueAmt });
            const remMsg = `🏫 *J.R.D. PUBLIC SCHOOL, मरुई*\n━━━━━━━━━━━━━━━━━━━━━━━\n👤 *विद्यार्थी:* *${args.student_name}* (${args.class_name || ''})\n🆔 *Enrolment:* \`${args.enrolment || ''}\`\n🚩 *कुल बकाया राशि: ₹${dueAmt}/-*\n📲 *भुगतान लिंक:* ${payAssets ? payAssets.payLink : ''}`;
            messageQueue.push({
                number: gPhone, studentName: args.student_name, className: args.class_name || '',
                totalAmount: dueAmt, message: remMsg, qrUrl: payAssets ? payAssets.qrUrl : '', type: 'FEE_REMINDER_COMBO'
            });
            saveQueueToDisk();
            processQueue();
            return { status: 'queued', sent_to: gPhone, amount: dueAmt };
        }
    
        if (name === 'prepare_fee_payment') {
            const data = await callSecurePhpApi('ai_gateway.php', {
                action: 'ai_fee_preview',
                sender_phone: ADMIN_OWNER_PHONE,
                student_query: args.student_query || '',
                class_name: args.class_name || '',
                months: args.months || [],
                academic_heads: args.academic_heads || [],
                lump_sum_amount: args.lump_sum_amount || 0,
                pay_mode: args.pay_mode || 'AUTO'
            });
            if (data.status === 'SUCCESS' && data.total_amount > 0) {
                setPendingProposal({
                    kind: 'FEE_PAYMENT',
                    engine_action: data.engine_action,
                    commit_payload: data.commit_payload,
                    summary: data
                });
            }
            return data;
        }
        if (name === 'confirm_fee_payment') {
            if (!getActiveProposal()) {
                return { status: 'NO_PROPOSAL', confirmation_message: '⚠️ सर, अभी कोई सक्रिय पेंडिंग फीस प्रस्ताव नहीं है। कृपया पहले फीस का हिसाब बनवाएँ।' };
            }
            const msgOut = await executePendingProposal();
            return { status: 'EXECUTED', confirmation_message: msgOut };
        }
       
        if (name === 'prepare_attendance') {
            const data = await callSecurePhpApi('ai_gateway.php', {
                action: 'ai_attendance_preview',
                sender_phone: ADMIN_OWNER_PHONE,
                target_type: args.target_type || 'STUDENT',
                date: args.date || '',
                teacher_query: args.teacher_query || '',
                status: args.status || '',
                class_name: args.class_name || '',
                default_status: args.default_status || '',
                entries: args.entries || []
            });
            if (data.status === 'SUCCESS' && data.commit_payload) {
                setPendingProposal({
                    kind: 'ATTENDANCE',
                    php_endpoint: data.php_endpoint,
                    commit_payload: data.commit_payload,
                    summary: data
                });
            }
            return data;
        }
       if (name === 'confirm_attendance') {
            if (!getActiveProposal()) {
                return { status: 'NO_PROPOSAL', confirmation_message: '⚠️ सर, अभी कोई सक्रिय पेंडिंग अटेंडेंस प्रस्ताव नहीं है। कृपया पहले अटेंडेंस का प्रीव्यू बनवाएँ।' };
            }
            const msgOut = await executePendingProposal();
            return { status: 'EXECUTED', confirmation_message: msgOut };
        }
        if (name === 'prepare_pdf_broadcast') {
            const pdfObj = getGroupPdf();
            if (!pdfObj) {
                return { status: 'NO_PDF', message: 'ग्रुप में अभी कोई हालिया PDF फ़ाइल नहीं मिली (या 10 मिनट पूरे हो गए)। कृपया पहले ग्रुप में PDF भेजें।' };
            }
            const tType = String(args.target_type || 'STUDENTS').toUpperCase();
            const clsName = String(args.class_name || '').trim();
            const qs = new URLSearchParams({
                action: 'get_broadcast_recipients',
                targetType: tType,
                className: clsName
            });
            const resp = await axios.get(`${PHP_API_BASE_URL}/api.php?${qs.toString()}`, {
                timeout: 15000,
                headers: { 'X-Service-Key': process.env.API_SERVICE_KEY || '' }
            });
            const list = Array.isArray(resp.data?.data) ? resp.data.data : [];

            const uniqueMap = new Map();
            for (const row of list) {
                const nPh = normalizeIndianPhone(row.phone);
                if (nPh && !uniqueMap.has(nPh)) {
                    uniqueMap.set(nPh, { phone: nPh, name: row.name || '' });
                }
            }
            const cleanRecipients = Array.from(uniqueMap.values());
            const targetLabel = (tType === 'TEACHERS') ? 'सभी शिक्षक' : `कक्षा ${clsName || 'सभी'}`;

            if (cleanRecipients.length === 0) {
                return { status: 'EMPTY_RECIPIENTS', message: `${targetLabel} के लिए कोई वैध नंबर नहीं मिला।` };
            }

            setPendingProposal({
                kind: 'BROADCAST_PDF',
                filePath: pdfObj.filePath,
                fileName: pdfObj.fileName,
                caption: args.caption || '',
                targetLabel: targetLabel,
                recipients: cleanRecipients
            });

            return {
                status: 'SUCCESS',
                file_name: pdfObj.fileName,
                target_label: targetLabel,
                recipient_count: cleanRecipients.length
            };
        }
        if (name === 'prepare_text_broadcast') {
            const tType = String(args.target_type || 'CLASS_STUDENTS').toUpperCase();
            const clsName = String(args.class_name || '').trim();
            const stuQuery = String(args.student_query || '').trim();
            const title = String(args.title || 'आवश्यक सूचना (OFFICIAL NOTICE)').trim();
            const bodyTxt = String(args.message_body || '').trim();

            if (!bodyTxt) return { status: 'ERROR', message: 'संदेश का मुख्य टेक्स्ट खाली है।' };

            const todayStr = new Date().toLocaleDateString('en-IN', {
                timeZone: 'Asia/Kolkata',
                day: '2-digit',
                month: 'short',
                year: 'numeric'
            });

            let recipients = [];
            let targetLabel = '';

            if (tType === 'SINGLE_STUDENT') {
                if (!stuQuery) return { status: 'ERROR', message: 'छात्र का नाम या Enrolment बताएं।' };
                const res = await callSecurePhpApi('ai_gateway.php', {
                    action: 'ai_fee_inquiry',
                    sender_phone: ADMIN_OWNER_PHONE,
                    student_query: stuQuery,
                    class_name: clsName
                });
                const list = Array.isArray(res?.students) ? res.students : [];
                if (!list.length) return { status: 'NOT_FOUND', message: `छात्र '${stuQuery}' नहीं मिला।` };
                if (list.length > 1) {
                    return {
                        status: 'MULTIPLE_MATCHES',
                        candidates: list.map(s => ({ name: s.name, class: s.class_name, father: s.father_name, enrolment: s.enrolment })),
                        message: 'एक से अधिक छात्र मिले हैं, कृपया कक्षा या पिता का नाम बताएं।'
                    };
                }
                const st = list[0];
                const cleanPh = normalizeIndianPhone(st.phone || st.contact_number);
                if (!cleanPh) return { status: 'NO_PHONE', message: `${st.name} का वैध मोबाइल नंबर डेटाबेस में नहीं है।` };
                recipients = [{ phone: cleanPh, name: st.name }];
                targetLabel = `${st.name} (${st.class_name}) के अभिभावक`;
            } else {
                const phpTarget = (tType === 'ALL_TEACHERS') ? 'TEACHERS' : 'STUDENTS';
                const qs = new URLSearchParams({
                    action: 'get_broadcast_recipients',
                    targetType: phpTarget,
                    className: clsName
                });
                const resp = await axios.get(`${PHP_API_BASE_URL}/api.php?${qs.toString()}`, {
                    timeout: 15000,
                    headers: { 'X-Service-Key': process.env.API_SERVICE_KEY || '' }
                });
                const rawList = Array.isArray(resp.data?.data) ? resp.data.data : [];
                const uniqueMap = new Map();
                for (const row of rawList) {
                    const nPh = normalizeIndianPhone(row.phone || row.mobile || row.contact_number);
                    if (nPh && !uniqueMap.has(nPh)) {
                        uniqueMap.set(nPh, { phone: nPh, name: row.name || '' });
                    }
                }
                recipients = Array.from(uniqueMap.values());
                targetLabel = (tType === 'ALL_TEACHERS') ? 'सभी शिक्षक' : `कक्षा ${clsName || 'सभी'}`;
            }

            if (!recipients.length) {
                return { status: 'EMPTY_RECIPIENTS', message: `${targetLabel} के लिए कोई वैध नंबर नहीं मिला।` };
            }

            const greeting = (tType === 'ALL_TEACHERS') ? 'आदरणीय शिक्षक/शिक्षिका जी,' : 'आदरणीय अभिभावक जी,';
            const formattedTemplate =
                `🏛️ *J.R.D. PUBLIC SCHOOL, मरुई (वाराणसी)*\n` +
                `📅 *दिनांक:* ${todayStr}\n` +
                `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                `📢 *${title}*\n\n` +
                `${greeting}\n` +
                `सादर प्रणाम 🙏\n\n` +
                `${bodyTxt}\n\n` +
                `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                `✍️ *प्रबंधन — J.R.D. Public School, मरुई*`;

            setPendingProposal({
                kind: 'BROADCAST_TEXT',
                targetLabel,
                recipients,
                formattedMessage: formattedTemplate
            });

            return {
                status: 'SUCCESS',
                target_label: targetLabel,
                recipient_count: recipients.length,
                preview_message: formattedTemplate
            };
        }
        return { status: 'error', message: 'Unknown tool' };
    } catch (toolErr) {
        console.error(`⚠️ AI Tool [${name}] Error:`, toolErr.message);
        return { status: 'error', message: toolErr.message };
    }
}

async function transcribeHindiAudioGroq(audioBase64) {
    const form = new FormData();
    const audioBuf = Buffer.from(audioBase64, 'base64');
    form.append('file', new Blob([audioBuf], { type: 'audio/ogg' }), 'voice.ogg');
    form.append('model', GROQ_STT_MODEL);
    form.append('language', 'hi');

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${GROQ_API_KEY}` },
        body: form
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || 'Whisper transcription failed');
    return (data.text || '').trim();
}
async function getAvailableGroqModels_() {
    const list = [...GROQ_MODELS];
    try {
        const r = await axios.get('https://api.groq.com/openai/v1/models', {
            headers: { Authorization: `Bearer ${GROQ_API_KEY}` },
            timeout: 10000
        });
        const ids = (r.data?.data || [])
            .map(m => m.id)
            .filter(id => id && !/whisper|guard|audio|tts|embed|vision/i.test(id));
        for (const id of ids) {
            if (!list.includes(id)) list.push(id);
        }
    } catch (e) {}
    return list;
}
async function groqChatPost(messages) {
    let lastErr;
    const models = await getAvailableGroqModels_();
    for (const model of models) {
        for (let attempt = 1; attempt <= 2; attempt++) {
            try {
                return await axios.post('https://api.groq.com/openai/v1/chat/completions', {
                    model,
                    messages,
                    tools: AI_TOOLS,
                    tool_choice: 'auto',
                    temperature: 0.2
                }, {
                    headers: { Authorization: `Bearer ${GROQ_API_KEY}`, 'Content-Type': 'application/json' },
                    timeout: 25000
                });
            } catch (e) {
                lastErr = e;
                const code = e.response?.status;
                if (code === 429 || code === 500 || code === 503) {
                    await new Promise(r => setTimeout(r, attempt * 2000));
                    continue;
                }
                break;
            }
        }
    }
    throw lastErr;
}

function isDirectConfirmText_(txt) {
    const t = String(txt || '').toLowerCase().replace(/[।.!?,]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t || t.length > 45) return false;
    if (/(नहीं|मत|रद्द|कैंसिल|रोको|no|nahi|nahin|cancel|stop|mat)/.test(t)) return false;
    return /^(जी\s*)?(ha|haa|haan|han|हाँ|हां|yes|ok|okay|theek hai|thik hai|ठीक है|confirm|कन्फर्म|कन्फ़र्म|pay|पे|जमा|save|सेव|send|भेजो|भेज)(\s+(जी|सर|भाई|कर दो|जमा कर दो|सेव कर दो|पे कर दो|भेज दो|भेज दीजिए|फीस जमा कर दो|फीस पे कर दो|अटेंडेंस सेव कर दो|करो|कर दीजिए|kar do|jama kar do|pay kar do|save kar do|bhej do|send kar do|fee jama kar do|fees jama kar do))?$/.test(t);
}

function isDirectCancelText_(txt) {
    const t = String(txt || '').toLowerCase().replace(/[।.!?,]/g, ' ').replace(/\s+/g, ' ').trim();
    return /^(no|nahi|nahin|नहीं|cancel|रद्द|कैंसिल|mat karo|मत करो|roko|रोको|नहीं करना|छोड़ दो)$/.test(t);
}
// =========================================================================
// 🌟 JRD DYNAMIC OFFICIAL TEACHER CARE & MOTIVATION ENGINE (ZERO-HARDCODE)
// =========================================================================
const teacherCareSessions = new Map();
const TEACHER_CARE_TTL_MS = 2 * 60 * 60 * 1000;

function isTeacherLeaveOrHealthContext_(text) {
    const t = String(text || '').toLowerCase();
    return /(छुट्टी|अवकाश|leave|नहीं\s*आ\s*(पाऊँगा|पाऊँगी|सकूँगा|सकूँगी|आऊँगा|आऊँगी|पाऊंगा|पाऊंगी|सकूंगा|सकूंगी|आऊंगा|आऊंगी)|आ\s*नहीं\s*(पाऊँगा|पाऊँगी|सकूँगा|सकूँगी)|तबीयत|tabiyat|तबियत|बुखार|bukhar|बीमार|bimar|सिरदर्द|पेट\s*दर्द|चक्कर|कमज़ोरी|कमजोरी|लेट\s*हो|late\s*ho|देर\s*हो|आ\s*रही|आ\s*रहा|आ\s*जाऊँगी|आ\s*जाऊँगा)/i.test(t);
}

async function generateDynamicOfficialTeacherMessage_(userData, userText, audioBase64 = null) {
    const tName = String(userData?.name || userData?.teacher_name || 'शिक्षक').trim();
    const tRole = String(userData?.designation || userData?.post || userData?.subject || 'शिक्षक').trim();
    const honour = /(मैम|mam|ma'am|devi|देवी|कुमारी|श्रीमती|mrs|ms)/i.test(tName) ? 'मैम' : 'जी';

    let spokenOrTyped = String(userText || '').trim();
    if (audioBase64 && GROQ_API_KEY) {
        try {
            spokenOrTyped = await transcribeHindiAudioGroq(audioBase64);
        } catch (e) {
            console.error('⚠️ Teacher voice transcription error:', e.message);
        }
    }

    const now = Date.now();
    const dateNowStr = new Date().toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });
    const timeNowStr = new Date().toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
    });

    const prevRec = teacherCareSessions.get(tName);
    const history = (prevRec && (now - prevRec.updatedAt) < TEACHER_CARE_TTL_MS && Array.isArray(prevRec.msgs))
        ? prevRec.msgs.slice(-6)
        : [];

    const promptInput = spokenOrTyped || 'शिक्षक ने वॉइस/संदेश भेजा है लेकिन टेक्स्ट स्पष्ट नहीं है, विनम्रता से स्थिति पूछें।';

    if (!GROQ_API_KEY) {
        return `🏫 *J.R.D. PUBLIC SCHOOL, मरुई (वाराणसी)*\n📌 *आधिकारिक शिक्षक संवाद • ${dateNowStr}*\n━━━━━━━━━━━━━━━━━━━━━━━\nआदरणीय *${tName}* ${honour},\nकृपया स्थिति स्पष्ट करें ताकि हम उचित परामर्श व व्यवस्था कर सकें।\n━━━━━━━━━━━━━━━━━━━━━━━\n– *J.R.D. Public School Administration*`;
    }

    const sysPrompt =
        `तुम J.R.D. Public School, मरुई (वाराणसी) के एक अत्यंत संवेदनशील, सम्मानजनक और बुद्धिमान स्कूल काउंसलर/कोऑर्डिनेटर हो। ` +
        `तुम्हें एक पंजीकृत शिक्षक के संदेश का जवाब **पूर्ण ऑफिशियल फॉर्मेट** में तैयार करना है।\n` +
        `शिक्षक का विवरण:\n- नाम: ${tName}\n- संबोधन: ${honour}\n- पद/विषय: ${tRole}\n- दिनांक व समय: ${dateNowStr}, ${timeNowStr}\n\n` +
        `कड़े नियम (कोई हार्डकोड न हो, हर जवाब स्थिति के अनुसार ताज़ा व स्वाभाविक बने):\n` +
        `1. पूरा आउटपुट एक **आधिकारिक स्कूल कम्युनिकेशन** जैसा होना चाहिए (ऊपर स्कूल व विषय/दिनांक की साफ़ हेडिंग, बीच में मानवीय संवाद, और नीचे सम्मानजनक समापन)।\n` +
        `2. यदि शिक्षक ने छुट्टी या न आ पाने की बात कही है और स्थिति **गंभीर/तेज़ बीमारी** (जैसे तेज़ बुखार, चक्कर, अधिक अस्वस्थता, अस्पताल/आपात स्थिति) लगे, तो दबाव न डालें — पहले सेहत, दवा और आराम की सलाह दें।\n` +
        `3. यदि स्थिति **हल्की परेशानी, थकान या सामान्य/अस्थायी कारण** जैसी लगे, तो आदरपूर्वक यह एहसास दिलाएँ कि उनके आने से कक्षाओं और बच्चों की पढ़ाई का प्रवाह व मोटिवेशन बना रहता है; यदि दवा/सहजता के बाद आ सकें तो ज़रूर पधारें, **5–10 मिनट की देरी भी हो जाए तो कोई संकोच न करें**, बस बता दें; और यदि वाकई न आ सकें तो भी संक्षेप में सूचित कर दें ताकि व्यवस्था हो सके।\n` +
        `4. यदि शिक्षक आगे की चैट में बताएँ कि वे आ रहे हैं (चाहे थोड़े लेट ही सही) या आराम ही करेंगे, तो पिछली बातचीत के संदर्भ में उसी के अनुरूप गर्मजोशी व सम्मान से जवाब दें।\n` +
        `5. भाषा शुद्ध, सहज और आदरपूर्ण हिंदी में हो; अनावश्यक लंबाई न बढ़ाएँ (लगभग 6–9 पंक्तियाँ)।`;

    const messages = [{ role: 'system', content: sysPrompt }, ...history, { role: 'user', content: promptInput }];

    let officialMsg = '';
    try {
        const aiRes = await groqBookChat({ messages, temperature: 0.45, max_tokens: 450 }, 20000);
        officialMsg = (aiRes.data?.choices?.[0]?.message?.content || '').trim();
    } catch (e) {
        console.error('❌ Teacher Care AI error:', e.message);
    }

    if (officialMsg) {
        teacherCareSessions.set(tName, {
            updatedAt: now,
            msgs: [...history, { role: 'user', content: promptInput }, { role: 'assistant', content: officialMsg }].slice(-6)
        });
        return officialMsg;
    }

    return `🏫 *J.R.D. PUBLIC SCHOOL, मरुई (वाराणसी)*\n📌 *आधिकारिक शिक्षक संवाद • ${dateNowStr}*\n━━━━━━━━━━━━━━━━━━━━━━━\nआदरणीय *${tName}* ${honour},\nकृपया अपनी स्थिति संक्षेप में साझा करें ताकि हम उचित परामर्श व कक्षा व्यवस्था कर सकें।\n━━━━━━━━━━━━━━━━━━━━━━━\n– *J.R.D. Public School Administration*`;
}
async function askJrdAiBrain(userText, audioBase64 = null) {
    if (!GROQ_API_KEY) return "⚠️ सर्वर में GROQ_API_KEY सेट नहीं है। कृपया Environment Variables में GROQ_API_KEY जोड़ें।";

    try {
        let finalQuery = (userText || '').trim();
        if (audioBase64) {
            finalQuery = await transcribeHindiAudioGroq(audioBase64);
            console.log(`🎙️ Whisper सुना: "${finalQuery}"`);
            if (!finalQuery) return "⚠️ सर, आपकी आवाज़ साफ़ सुनाई नहीं दी, कृपया दोबारा बोलें।";
        }

        // 🔒 100% CODE-LOCKED CONFIRMATION (Text + Voice Note dono par kaam karega — AI kabhi jhooth nahi bolega)
        const activeProp = getActiveProposal();
        if (activeProp && isDirectConfirmText_(finalQuery)) {
            return await executePendingProposal();
        }
        if (activeProp && isDirectCancelText_(finalQuery)) {
            clearPendingProposal();
            return "❌ पेंडिंग प्रस्ताव रद्द कर दिया गया है सर। कोई एंट्री नहीं की गई।";
        }
        if (!activeProp && isDirectConfirmText_(finalQuery)) {
            return "⚠️ सर, अभी कोई सक्रिय पेंडिंग प्रस्ताव नहीं है (या समय समाप्त हो गया है)। कृपया पहले फीस या अटेंडेंस का आदेश दें।";
        }

        const systemMsg = {
            role: "system",
            content: "तुम J.R.D. Public School, Marui के Director (सर्वेश सर) के पर्सनल AI सेक्रेटरी हो। हमेशा संक्षिप्त, सटीक और आदरपूर्ण हिंदी में जवाब दो ('सर' कहकर संबोधित करो)। बिना डेटा देखे अंदाज़ा मत लगाओ — हमेशा दिए गए tools का इस्तेमाल करो। ज़रूरी नियम: 1) Google Sheet/DB में नाम English में हैं, इसलिए tool call में शुद्ध English नाम भेजो। 2) class_name में सिर्फ़ नंबर या क्लास नाम भेजो ('8', '10', 'LKG')। 3) जब prepare_fee_payment से 'formatted_fee_report' और 'breakdown' मिले, तो तुम खुद कोई जोड़-घटाव (math) मत करो — PHP का वही exact 'formatted_fee_report' और *बोल्ड* में जमा होने वाली राशि ज्यों का त्यों दिखाओ और सर से कन्फ़र्मेशन (हाँ/नहीं) माँगो। 4) बिना confirm_fee_payment या confirm_attendance टूल से 'EXECUTED' आए कभी मत बोलो कि फीस जमा या अटेंडेंस सेव हो गई।"
        };
        const workingMessages = [systemMsg, ...aiChatHistory, { role: "user", content: finalQuery }];

        for (let step = 0; step < 5; step++) {
            const res = await groqChatPost(workingMessages);
            const msg = res.data?.choices?.[0]?.message;
            if (!msg) break;
            workingMessages.push(msg);

            if (msg.tool_calls && msg.tool_calls.length > 0) {
                for (const tc of msg.tool_calls) {
                    const fnName = tc.function.name;
                    let fnArgs = {};
                    try { fnArgs = JSON.parse(tc.function.arguments || '{}'); } catch (e) {}
                    const toolResult = await runAiTool(fnName, fnArgs);
                    // 🔒 Student Fee Inquiry (Tuition + Academic सीधा exact report)
                    if (fnName === 'search_student' && toolResult?.status === 'SUCCESS' && Array.isArray(toolResult.students) && toolResult.students.length > 0) {
                        const reports = toolResult.students.map(st => st.formatted_fee_report).filter(Boolean).join('\n\n═══════════════════════\n\n');
                        if (reports) {
                            aiChatHistory.push({ role: "user", content: finalQuery });
                            aiChatHistory.push({ role: "assistant", content: reports });
                            if (aiChatHistory.length > 8) aiChatHistory = aiChatHistory.slice(-8);
                            return reports;
                        }
                    }

                    // 🔒 PDF Broadcast Preview
                    if (fnName === 'prepare_pdf_broadcast' && toolResult?.status === 'SUCCESS') {
                        const pdfPreview =
                            `📄 *PDF ब्रॉडकास्ट प्रीव्यू (PREVIEW)*\n` +
                            `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                            `📌 *फ़ाइल:* \`${toolResult.file_name}\`\n` +
                            `🎯 *लक्ष्य:* ${toolResult.target_label}\n` +
                            `👥 *कुल प्राप्तकर्ता:* *${toolResult.recipient_count}* नंबर\n` +
                            `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                            `👉 _क्या यह PDF भेज दूँ सर? कृपया *हाँ* या *नहीं* लिखें/बोलें।_`;
                        aiChatHistory.push({ role: "user", content: finalQuery });
                        aiChatHistory.push({ role: "assistant", content: pdfPreview });
                        if (aiChatHistory.length > 8) aiChatHistory = aiChatHistory.slice(-8);
                        return pdfPreview;
                    }

                    // 🔒 Text / Notice Broadcast Preview
                    if (fnName === 'prepare_text_broadcast' && toolResult?.status === 'SUCCESS' && toolResult?.preview_message) {
                        const smsPreview =
                            `📩 *SMS / नोटिस प्रीव्यू (PREVIEW)*\n` +
                            `🎯 *लक्ष्य:* ${toolResult.target_label} (*${toolResult.recipient_count}* नंबर)\n` +
                            `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                            `${toolResult.preview_message}\n` +
                            `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                            `👉 _क्या यह संदेश भेज दूँ सर? कृपया *हाँ* या *नहीं* लिखें/बोलें।_`;
                        aiChatHistory.push({ role: "user", content: finalQuery });
                        aiChatHistory.push({ role: "assistant", content: smsPreview });
                        if (aiChatHistory.length > 8) aiChatHistory = aiChatHistory.slice(-8);
                        return smsPreview;
                    }

                  // 🔒 Fee Preview आते ही सीधा Bold + Exact PHP Report + Prior Arrears चेतावनी भेजें
                    if (fnName === 'prepare_fee_payment' && toolResult?.status === 'SUCCESS' && toolResult?.formatted_fee_report) {
                        const arrearsBlock = (toolResult.has_prior_arrears && Array.isArray(toolResult.prior_arrears) && toolResult.prior_arrears.length > 0)
                            ? `\n\n⚠️ *पिछला बकाया चेतावनी (PRIOR UNPAID DUES):*\n` +
                              toolResult.prior_arrears.map(a => `• *${a.label}:* *₹${a.due}/-*`).join('\n')
                            : '';

                        const bdLines = (toolResult.breakdown || []).map(b => `• *${b.label}:* *₹${b.amount}/-*`).join('\n');
                        const payBlock = toolResult.total_amount > 0
                            ? `\n\n🧾 *अभी जमा होने वाला प्रस्ताव (PROPOSAL):*\n${bdLines}\n━━━━━━━━━━━━━━━━━━\n💰 *कुल जमा राशि:* *₹${toolResult.total_amount}/-*\n\n👉 _क्या इसे जमा (PAID) कर दूँ सर? कृपया *हाँ* या *नहीं* लिखें/बोलें।_`
                            : '';

                        const directReply = `${toolResult.formatted_fee_report}${arrearsBlock}${payBlock}`;
                        aiChatHistory.push({ role: "user", content: finalQuery });
                        aiChatHistory.push({ role: "assistant", content: directReply });
                        if (aiChatHistory.length > 8) aiChatHistory = aiChatHistory.slice(-8);
                        return directReply;
                    }

                    // 🔒 Confirm tool chale toh uska exact message seedha return karo
                    if ((fnName === 'confirm_fee_payment' || fnName === 'confirm_attendance') && toolResult?.confirmation_message) {
                        return toolResult.confirmation_message;
                    }

                    workingMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify(toolResult)
                    });
                }
                continue;
            }

            const replyText = (msg.content || '').trim() || "जी सर, कार्य पूर्ण हुआ।";
            aiChatHistory.push({ role: "user", content: finalQuery });
            aiChatHistory.push({ role: "assistant", content: replyText });
            if (aiChatHistory.length > 8) aiChatHistory = aiChatHistory.slice(-8);

            return replyText;
        }
        return "⚠️ अभी उत्तर तैयार करने में समस्या आई, कृपया दोबारा पूछें।";
    } catch (apiErr) {
        const detail = apiErr.response?.data?.error?.message || apiErr.message;
        console.error('❌ Groq API Error:', detail);
        return `⚠️ AI सेवा त्रुटि: ${detail}`;
    }
}
// =========================================================================
// 🛡️ JRD SECURE GUARDIAN AI ENGINE (5-LAYER ZERO-TRUST + LEAK-FREE)
// =========================================================================
const GUARDIAN_DAILY_LIMIT = 10; // हर गार्जियन नंबर पर रोज़ाना अधिकतम 10 AI सवाल
const guardianQuotaMap = new Map(); // key: phone -> { date, count }
const guardianBusySet = new Set();  // हर गार्जियन का अलग Anti-Race लॉक

const GUARDIAN_AI_TOOLS = [
    {
        type: "function",
        function: {
            name: "get_my_child_fees",
            description: "Get live fee status, paid list, due list, and UPI payment link ONLY for the guardian's own registered child(ren).",
            parameters: {
                type: "object",
                properties: {
                    enrolment: { type: "string", description: "Optional enrolment of one of the guardian's registered children" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "get_my_child_attendance",
            description: "Get today's and recent attendance records ONLY for the guardian's own registered child(ren).",
            parameters: {
                type: "object",
                properties: {
                    enrolment: { type: "string", description: "Optional enrolment of one of the guardian's registered children" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "get_my_child_login",
            description: "Get student portal login ID (enrolment), password, and portal link ONLY for the guardian's own registered child(ren).",
            parameters: { type: "object", properties: {} }
        }
    },
    {
        type: "function",
        function: {
            name: "get_school_info",
            description: "Get J.R.D. Public School timings, address/location, admission info, and official portal/app link.",
            parameters: { type: "object", properties: {} }
        }
    }
];

function checkGuardianQuota_(phone) {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const rec = guardianQuotaMap.get(phone);
    if (!rec || rec.date !== today) {
        guardianQuotaMap.set(phone, { date: today, count: 1 });
        return true;
    }
    if (rec.count >= GUARDIAN_DAILY_LIMIT) return false;
    rec.count += 1;
    return true;
}

// 🔒 Layer 1 & 2: Server-Side Whitelist Lock (AI कभी किसी दूसरे बच्चे का Enrolment पास नहीं कर सकता)
async function runGuardianSecureTool(name, args, senderPhone, registeredStudents) {
    try {
        const allowedList = Array.isArray(registeredStudents) ? registeredStudents : [];
        if (allowedList.length === 0 && name !== 'get_school_info') {
            return { status: 'error', message: 'आपके नंबर से कोई छात्र पंजीकृत नहीं है।' };
        }

        // केवल उसी के रजिस्टर्ड बच्चों में से फ़िल्टर करें (अगर AI कोई बाहर का enrolment भेजे तो इग्नोर होगा)
        const reqEnr = String(args?.enrolment || '').trim().toLowerCase();
        let targetStudents = allowedList;
        if (reqEnr) {
            const matched = allowedList.filter(s => String(s.enrolment || '').trim().toLowerCase() === reqEnr);
            if (matched.length > 0) targetStudents = matched;
        }

        if (name === 'get_my_child_fees') {
            const results = [];
            for (const st of targetStudents) {
                const rq = encodeURIComponent(st.enrolment || st.name || '');
                const r = await axios.get(`${GOOGLE_SCRIPT_URL}?action=get_student&phone=${senderPhone}&query=${rq}`, { timeout: 15000 });
                const d = r.data?.data;
                if (r.data?.status === 'success' && d) {
                    const payAssets = buildGuardianPaymentAssets(d);
                    results.push({
                        name: d.name,
                        class: d.class,
                        enrolment: d.enrolment,
                        total_paid: d.total_paid || 0,
                        current_due: d.current_due || 0,
                        old_due: d.old_due || 0,
                        grand_due: d.grand_due || 0,
                        due_list: d.due_list || '',
                        pay_link: payAssets ? payAssets.payLink : ''
                    });
                }
            }
            return { status: 'success', children_fees: results };
        }

        if (name === 'get_my_child_attendance') {
            const results = [];
            for (const st of targetStudents) {
                const enr = String(st.enrolment || '').trim();
                if (!enr) continue;
                const url = `${GOOGLE_SCRIPT_URL}?action=admin_ai_query&type=student_attendance&token=${GAS_TOKEN}&q=${encodeURIComponent(enr)}`;
                const r = await axios.get(url, { timeout: 15000 });
                results.push({
                    name: st.name,
                    class: st.class,
                    enrolment: enr,
                    summary: r.data?.summary || {},
                    recent_records: (r.data?.records || []).slice(0, 7)
                });
            }
            return { status: 'success', children_attendance: results };
        }

        if (name === 'get_my_child_login') {
            return {
                status: 'success',
                portal_url: 'https://jrdschool.online/studentdemo.html',
                logins: targetStudents.map(st => ({
                    name: st.name,
                    class: st.class,
                    login_id: st.enrolment,
                    password: st.password || 'jrd123'
                }))
            };
        }

        if (name === 'get_school_info') {
            return {
                school: 'J.R.D. Public School, मरुई, चोलापुर, वाराणसी (उ.प्र.) - 221208',
                timings: 'प्रातः 07:30 AM से दोपहर 01:30 PM तक (सोमवार से शनिवार)',
                portal: 'https://jrdschool.online/studentdemo.html',
                admission: 'सत्र 2026-27 के लिए प्रवेश प्रारंभ है। अधिक जानकारी हेतु विद्यालय कार्यालय में संपर्क करें।'
            };
        }

        return { status: 'error', message: 'अनुमति नहीं है।' };
    } catch (err) {
        console.error(`⚠️ Guardian Tool [${name}] Error:`, err.message);
        return { status: 'error', message: 'डेटा प्राप्त करने में अस्थायी समस्या आई।' };
    }
}

async function groqGuardianPost(messages) {
    let lastErr;
    const models = await getAvailableGroqModels_();
    for (const model of models) {
        for (let attempt = 1; attempt <= 2; attempt++) {
            try {
                return await axios.post('https://api.groq.com/openai/v1/chat/completions', {
                    model,
                    messages,
                    tools: GUARDIAN_AI_TOOLS,
                    tool_choice: 'auto',
                    temperature: 0.2
                }, {
                    headers: { Authorization: `Bearer ${GROQ_API_KEY}`, 'Content-Type': 'application/json' },
                    timeout: 25000
                });
            } catch (e) {
                lastErr = e;
                const code = e.response?.status;
                if (code === 429 || code === 500 || code === 503) {
                    await new Promise(r => setTimeout(r, attempt * 2000));
                    continue;
                }
                break;
            }
        }
    }
    throw lastErr;
}

async function askGuardianSecureAi(userText, audioBase64, senderPhone, registeredStudents) {
    if (!GROQ_API_KEY) return null;

    let finalQuery = (userText || '').trim();
    if (audioBase64) {
        finalQuery = await transcribeHindiAudioGroq(audioBase64);
        console.log(`🎙️ Guardian Voice [${senderPhone}]: "${finalQuery}"`);
        if (!finalQuery) return "🙏 आदरणीय अभिभावक जी, आपकी आवाज़ साफ़ सुनाई नहीं दी। कृपया दोबारा बोलें या *1* लिखकर भेजें।";
    }

    const allowedChildrenText = (registeredStudents || [])
        .map(s => `${s.name} (Class: ${s.class}, Enrolment: ${s.enrolment})`)
        .join(', ');

    const systemMsg = {
        role: "system",
        content: `तुम J.R.D. Public School, मरुई (वाराणसी) के आधिकारिक अभिभावक हेल्पडेस्क सहायक हो। विनम्र और संक्षिप्त हिंदी में जवाब दो ('आदरणीय अभिभावक जी' कहकर)।
कड़ा सुरक्षा नियम (ZERO-LEAK):
1. इस अभिभावक के नंबर से केवल ये विद्यार्थी जुड़े हैं: [${allowedChildrenText}]।
2. तुम केवल इन्हीं विद्यार्थियों की फीस, उपस्थिति, लॉगिन और स्कूल की सामान्य जानकारी दोगे।
3. यदि कोई किसी अन्य बच्चे, शिक्षक की सैलरी, स्कूल के कुल कलेक्शन या किसी बाहरी व्यक्ति की जानकारी मांगे, तो विनम्रता से मना कर दो कि सुरक्षा कारणों से केवल आपके पंजीकृत बच्चे की जानकारी ही दी जा सकती है।
4. बिना टूल चलाए कोई भी फीस या उपस्थिति का अंदाज़ा मत लगाओ।`
    };

    const workingMessages = [systemMsg, { role: "user", content: finalQuery }];

    for (let step = 0; step < 4; step++) {
        const res = await groqGuardianPost(workingMessages);
        const msg = res.data?.choices?.[0]?.message;
        if (!msg) break;
        workingMessages.push(msg);

        if (msg.tool_calls && msg.tool_calls.length > 0) {
            for (const tc of msg.tool_calls) {
                const fnName = tc.function.name;
                let fnArgs = {};
                try { fnArgs = JSON.parse(tc.function.arguments || '{}'); } catch (e) {}
                const toolResult = await runGuardianSecureTool(fnName, fnArgs, senderPhone, registeredStudents);
                workingMessages.push({
                    role: "tool",
                    tool_call_id: tc.id,
                    content: JSON.stringify(toolResult)
                });
            }
            continue;
        }
        return (msg.content || '').trim() || "🙏 आदरणीय अभिभावक जी, मुख्य मेन्यू के लिए *Hi* लिखें।";
    }
    return "🙏 आदरणीय अभिभावक जी, अभी जानकारी निकालने में समस्या आई। कृपया *1* लिखकर भेजें।";
}
const PAUSE_DURATION_MS = 45 * 60 * 1000; // ⏱️ 45 मिनट
const APK_DOWNLOAD_URL = "https://github.com/आपका-यूजरनेम/रिपॉजिटरी/releases/download/v1.0/JRD_School.apk"; // 📲 असली APK लिंक यहाँ डालें
const msgRetryCounterCache = new Map();

let sock = null;
let currentQrCode = '';
let isBotReady = false;
let isConnecting = false;
let failCount = 0;

function forceClearAuthFolder() {
    try {
        if (sock) {
            try { sock.ev.removeAllListeners(); } catch (e) {}
            try { sock.ws?.close(); } catch (e) {}
            sock = null;
        }
        if (fs.existsSync(AUTH_FOLDER)) {
            fs.rmSync(AUTH_FOLDER, { recursive: true, force: true });
            console.log('🧹 Auth Folder पूरी तरह से साफ़ कर दिया गया!');
        }
    } catch (e) {
        console.error('❌ Auth Folder साफ़ करने में त्रुटि:', e.message);
    }
}
// ☁️ Google Sheet (AuthBackup) se WhatsApp Session Auto-Restore & Auto-Backup
let authBackupTimer = null;

async function restoreAuthFromSheet() {
    try {
        if (fs.existsSync(path.join(AUTH_FOLDER, 'creds.json'))) return; // Local already hai
        console.log('☁️ Google Sheet se WhatsApp session restore kiya ja raha hai...');
        const url = `${GOOGLE_SCRIPT_URL}?action=get_auth_zip&key=SESSION_ZIP_DATA&token=${GAS_TOKEN}`;
        const res = await axios.get(url, { timeout: 15000 });
        if (res.data && res.data.status === 'success' && res.data.value) {
            const jsonStr = zlib.gunzipSync(Buffer.from(res.data.value, 'base64')).toString('utf8');
            const files = JSON.parse(jsonStr);
            if (!fs.existsSync(AUTH_FOLDER)) fs.mkdirSync(AUTH_FOLDER, { recursive: true });
            for (const [fname, content] of Object.entries(files)) {
                fs.writeFileSync(path.join(AUTH_FOLDER, fname), content, 'utf8');
            }
            console.log(`✅ Session restore ho gaya (${Object.keys(files).length} files) — QR scan ki zaroorat nahi!`);
        } else {
            console.log('ℹ️ Sheet me koi purana session backup nahi mila, naya QR banega.');
        }
    } catch (e) {
        console.error('⚠️ Session restore error:', e.message);
    }
}

function scheduleAuthBackup() {
    if (authBackupTimer) clearTimeout(authBackupTimer);
    authBackupTimer = setTimeout(async () => {
        try {
            if (!fs.existsSync(path.join(AUTH_FOLDER, 'creds.json'))) return;
            const files = {};
            for (const f of fs.readdirSync(AUTH_FOLDER)) {
                if (f === 'creds.json' || f.startsWith('app-state-sync-key-')) {
                    files[f] = fs.readFileSync(path.join(AUTH_FOLDER, f), 'utf8');
                }
            }
            let b64 = zlib.gzipSync(Buffer.from(JSON.stringify(files), 'utf8')).toString('base64');
            // Google Sheet 1 cell limit (50,000 chars) se bachav: agar bada ho to sirf creds.json save karo
            if (b64.length > 45000) {
                const onlyCreds = { 'creds.json': files['creds.json'] };
                b64 = zlib.gzipSync(Buffer.from(JSON.stringify(onlyCreds), 'utf8')).toString('base64');
            }
            await axios.post(GOOGLE_SCRIPT_URL, {
                action: 'save_auth_zip',
                token: process.env.API_TOKEN || '',
                key: 'SESSION_ZIP_DATA',
                value: b64
            }, { headers: { 'Content-Type': 'application/json' }, timeout: 15000 });
            console.log(`☁️ WhatsApp session Google Sheet me backup ho gaya (${b64.length} chars)`);
        } catch (e) {
            console.error('⚠️ Session backup error:', e.message);
        }
    }, 5000);
}
function pnJidToIndianMobile(candidate) {
    if (!candidate || typeof candidate !== 'string') return null;
    if (candidate.includes('@lid')) return null;

    let digits = candidate.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');

    if (digits.length === 12 && digits.startsWith('91')) {
        const p = digits.substring(2);
        if (/^[6-9]\d{9}$/.test(p)) return p;
    }
    if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) return digits;
    if (digits.length > 0 && digits.length <= 13) {
        const match = digits.match(/[6-9]\d{9}/);
        if (match && match[0]) return match[0];
    }
    return null;
}

async function extractGuardianPhone(jid, msg) {
    try {
        const directCandidates = [];
        if (msg?.key?.remoteJidAlt) directCandidates.push(msg.key.remoteJidAlt);
        if (msg?.key?.participantAlt) directCandidates.push(msg.key.participantAlt);
        if (msg?.key?.participant) directCandidates.push(msg.key.participant);
        if (msg?.key?.remoteJid) directCandidates.push(msg.key.remoteJid);
        if (jid) directCandidates.push(jid);

        const ctx = msg?.message?.extendedTextMessage?.contextInfo;
        if (ctx?.participant) directCandidates.push(ctx.participant);

        const lidCandidates = [...new Set(directCandidates.filter(c => typeof c === 'string' && c.includes('@lid')))];

        for (const candidate of directCandidates) {
            const phone = pnJidToIndianMobile(candidate);
            if (phone) {
                lidCandidates.forEach(lidJid => saveLidPhoneMapping(lidJid, phone));
                return phone;
            }
        }

        for (const lidJid of lidCandidates) {
            try {
                const resolved = await sock?.signalRepository?.lidMapping?.getPNForLID?.(lidJid);
                const phone = pnJidToIndianMobile(resolved);
                if (phone) {
                    saveLidPhoneMapping(lidJid, phone);
                    return phone;
                }
            } catch (e) {}
        }

        for (const lidJid of lidCandidates) {
            if (lidPhoneMap[lidJid]) return lidPhoneMap[lidJid];
        }

        return null;
    } catch (e) {
        console.error('❌ extractGuardianPhone त्रुटि:', e.message);
        return null;
    }
}
// 🔎 नंबर डेटाबेस में चेक करो और पूरा डेटा वापस लो
async function checkRegisteredNumber(phone) {
    try {
        const url = `${GOOGLE_SCRIPT_URL}?action=check_user&phone=${phone}&token=${GAS_TOKEN}`;
        const r = await axios.get(url, { timeout: 12000 });
        console.log(`🔎 check_user [${phone}] ->`, JSON.stringify(r.data));
        if (r.data && (r.data.role === 'teacher' || r.data.role === 'guardian')) {
            return r.data; // isme role, teacher_id, password, post sab milega
        }
        if (r.data && r.data.status === 'unregistered_number') {
            return { role: 'unregistered' };
        }
        return { role: 'error' };
    } catch (e) {
        console.error('❌ check_user त्रुटि:', e.message);
        return { role: 'error' };
    }
}
// 📊 Teacher Current & Last Month Attendance Report Helper
async function sendTeacherAttendanceSummary(jid, phone, month, year, monthName) {
    try {
        await sendReply(jid, `⏳ माह *${monthName} (${year})* की उपस्थिति रिपोर्ट निकाली जा रही है, कृपया प्रतीक्षा करें...`);

        const url = `${GOOGLE_SCRIPT_URL}?action=get_teacher_attendance&phone=${phone}&month=${month}&year=${year}&token=${GAS_TOKEN}`;
        const res = await axios.get(url, { timeout: 15000 });
        const resData = res.data;

        if (!resData || resData.status !== 'success' || !resData.records || resData.records.length === 0) {
            await sendReply(jid, `⚠️ माह *${monthName} (${year})* के लिए कोई उपस्थिति रिकॉर्ड दर्ज नहीं मिला।`);
            return;
        }

        let report = `📊 *उपस्थिति रिपोर्ट: ${monthName} ${year}*\n`;
        report += `🏫 *J.R.D. Public School, Marui*\n`;
        report += `━━━━━━━━━━━━━━━━━━━━━━━\n`;
        report += `✅ कुल उपस्थित (PRESENT): ${resData.summary.present || 0} दिन\n`;
        report += `❌ कुल अनुपस्थित (ABSENT): ${resData.summary.absent || 0} दिन\n`;
        if (resData.summary.leave) {
            report += `🏖️ स्वीकृत अवकाश (LEAVE): ${resData.summary.leave} दिन\n`;
        }
        report += `━━━━━━━━━━━━━━━━━━━━━━━\n\n`;
        report += `📅 *दैनिक विवरण (Date-wise):*\n`;

        resData.records.forEach(r => {
            let icon = '✅';
            if (r.status.includes('ABSENT') || r.status === 'A') icon = '❌';
            else if (r.status.includes('LEAVE') || r.status === 'L') icon = '🏖️';

            report += `${icon} *${r.date}:* ${r.status} (आगमन: ${r.inTime || '--'} | प्रस्थान: ${r.outTime || '--'})\n`;
        });

        report += `\n🔗 *पोर्टल लिंक:* https://jrdschool.online/teacherlive.html`;

        await sendReply(jid, report);
    } catch (err) {
        console.error('Teacher attendance error:', err.message);
        await sendReply(jid, `⚠️ रिपोर्ट प्राप्त करने में तकनीकी समस्या आई है। कृपया थोड़ी देर बाद प्रयास करें।`);
    }
}
async function startBot(skipRestore = false) {
    if (isConnecting) return;
    isConnecting = true;

    try {
        console.log('⚡ JRD VIP WhatsApp Bot प्रारंभ हो रहा है...');
        if (!skipRestore) await restoreAuthFromSheet();
        const { state, saveCreds } = await useMultiFileAuthState(AUTH_FOLDER);

        let latestVersion = [2, 3000, 1027934701];
        try {
            const fetched = await fetchLatestWaWebVersion();
            if (fetched && fetched.version) latestVersion = fetched.version;
        } catch (e) {
            try {
                const fb = await fetchLatestBaileysVersion();
                if (fb && fb.version) latestVersion = fb.version;
            } catch (e2) {}
        }
        console.log('📱 Using WA Web Version:', latestVersion.join('.'));

        sock = makeWASocket({
            auth: state,
            version: latestVersion,
            logger: pino({ level: 'silent' }),
            printQRInTerminal: false,
            syncFullHistory: false,
            markOnlineOnConnect: true,
            browser: Browsers.ubuntu('Chrome'),
            msgRetryCounterCache,
            retryRequestDelayMs: 1000,
            maxMsgRetryCount: 5,
            getMessage: async (key) => {
                if (messageCache.has(key.id)) return messageCache.get(key.id);
                return { conversation: 'JRD Public School' };
            }
        });

        sock.ev.on('creds.update', async () => {
            await saveCreds();
            scheduleAuthBackup();
        });

        sock.ev.on('connection.update', (update) => {
            const { connection, lastDisconnect, qr } = update;

            if (qr) {
                currentQrCode = qr;
                isConnecting = false;
                console.log('✅ 🔥 नया QR Code तैयार है! /qr खोलें।');
                qrcodeTerminal.generate(qr, { small: true });
            }

           if (connection === 'close') {
                isBotReady = false;
                isConnecting = false;
                failCount++;
                const statusCode = lastDisconnect?.error?.output?.statusCode;
                const reason = lastDisconnect?.error?.message || 'Unknown';
                console.log(`⚠️ Disconnect (${failCount}/3) | Code: ${statusCode} | Reason: ${reason}`);

                if (statusCode === DisconnectReason.loggedOut || statusCode === 401 || statusCode === 405 || failCount >= 3) {
                    console.log('🧹 Purana session kharab hai — khud saaf karke naya QR bana raha hoon...');
                    failCount = 0;
                    forceClearAuthFolder();
                    setTimeout(() => startBot(true), 3000);
                } else {
                    setTimeout(() => startBot(), 4000);
                }
            } else if (connection === 'open') {
                failCount = 0;
                isConnecting = false;
                currentQrCode = '';
                isBotReady = true;
                console.log('\n=============================================');
                console.log(' 🎉 JRD VIP ERP Bot Active & Ready! ');
                console.log('=============================================\n');
                 if (messageQueue.length > 0) processQueue();   
            }
        });

       sock.ev.on('messages.upsert', async ({ messages, type }) => {
            if (type !== 'notify') return;
            for (const msg of messages) {
                await (async () => {
                    if (!msg.message) return;

            const jid = msg.key.remoteJid;
            if (!jid || jid === 'status@broadcast') return;
            if (botSentIds.has(msg.key.id)) return; // खुद के रिप्लाई पर लूप रोकें

            // 📦 Disappearing (24h/7d/90d) चैट के मैसेज wrapper के अंदर आते हैं — पहले खोलें
            msg.message = normalizeMessageContent(msg.message);
            const m0 = msg.message || {};
            // 🛡️ सिर्फ़ असली टेक्स्ट / वॉइस / डॉक्यूमेंट (टाइमर, reaction, sticker, delete पर चुप)
            if (!(m0.conversation || m0.extendedTextMessage?.text || m0.audioMessage || m0.documentMessage)) return;

            // ⏳ रीकनेक्ट पर आए पुराने मैसेज का जवाब न दें
            const ts = msg.messageTimestamp?.toNumber ? msg.messageTimestamp.toNumber() : Number(msg.messageTimestamp || 0);
            if (ts && Date.now() / 1000 - ts > 10 * 60) return;

            const rawText = (msg.message.conversation || msg.message.extendedTextMessage?.text || '').trim();
            const lowerText = rawText.toLowerCase();
            const isMenuWord = ['hi', 'hii', 'hiii', 'hy', 'hey', 'hello', 'helo', 'menu', 'start', 'namaste', 'namaskar', 'pranam', 'good morning', 'suprabhat', 'jai hind', 'हाय', 'हेलो', 'नमस्ते', 'नमस्कार', 'प्रणाम', 'जय हिंद', 'मेन्यू']
                .includes(lowerText.replace(/[.!,।🙏]/g, '').trim());

           // 🤖 JRD AI COMMAND CENTER (Private Group: Text + Voice Note दोनों समझेगा)
            if (jid.endsWith('@g.us')) {
                if (msg.key.fromMe && lowerText === '!setup-ai') {
                    aiGroupJid = jid;
                    try { fs.writeFileSync(AI_GROUP_FILE, JSON.stringify({ jid })); } catch (e) {}
                    console.log('🤖 AI_GROUP_JID:', jid);
                    await sendAiBoxReply(jid, {
                        text: `🤖 *JRD AI COMMAND CENTER सक्रिय हो गया!*\n━━━━━━━━━━━━━━━━━━━━━━━\n📌 *स्थायी सेटअप (suga.app Variables में सेव करें):*\n\`AI_GROUP_JID\` = \`${jid}\`\n\nसर, अब आप यहाँ **बोलकर (Voice Note)** या **लिखकर** कुछ भी पूछ सकते हैं:\n• _"कक्षा 8 के रोहन की कितनी फीस बाकी है?"_\n• _"इसके गार्जियन को रिमाइंडर भेज दो"_\n• _"कक्षा 10 के सबसे बड़े बकायादार बताओ"_\n• _"आज कौन से टीचर आए हैं?"_\n• चैट मेमोरी रीसेट करने हेतु: \`!reset-ai\``
                    });
                    return;
                }

                if (!aiGroupJid || jid !== aiGroupJid) return;
                if (!(await isAuthorizedAdminAiMsg(jid, msg))) return;

                // 🛡️ Anti-Loop & Anti-Race सुरक्षा (बॉट खुद की वॉइस या टेक्स्ट पर कभी नहीं बोलेगा)
                if (isAiBusy || rawText.startsWith('🤖 *JRD AI') || rawText.startsWith('⚠️ AI')) return;

                if (lowerText === '!reset-ai') {
                    aiChatHistory = [];
                    await sendAiBoxReply(jid, { text: `🤖 *JRD AI:*\n✅ चैट मेमोरी साफ़ कर दी गई है सर। नया सवाल पूछें।` });
                    return;
                }

               // 👇 यहाँ से नया कन्फ़र्मेशन/कैंसिल ब्लॉक जोड़ें
                if (getActiveProposal() && isDirectConfirmText_(rawText)) {
                    isAiBusy = true;
                    try {
                        const resultMsg = await executePendingProposal();
                        await sendAiBoxReply(jid, { text: `🤖 *JRD AI:*\n${resultMsg}` });
                    } finally {
                        setTimeout(() => { isAiBusy = false; }, 1500);
                    }
                    return;
                }

                if (getActiveProposal() && isDirectCancelText_(rawText)) {
                    clearPendingProposal();
                    await sendAiBoxReply(jid, { text: `🤖 *JRD AI:*\n❌ पेंडिंग प्रस्ताव रद्द कर दिया गया है सर। कोई एंट्री नहीं की गई।` });
                    return;
                }
                // 👆 यहाँ तक
const docMsg = msg.message.documentMessage;
                const isPdfDoc = !!(docMsg && (
                    String(docMsg.mimetype || '').toLowerCase().includes('pdf') ||
                    String(docMsg.fileName || '').toLowerCase().endsWith('.pdf')
                ));

                if (isPdfDoc) {
                    isAiBusy = true;
                    try {
                        const buf = await downloadMediaMessage(msg, 'buffer', {}, { logger: pino({ level: 'silent' }) });
                        if (!buf || buf.length < 100) throw new Error('PDF डाउनलोड नहीं हो सकी');

                        const safeName = (docMsg.fileName || `Document_${Date.now()}.pdf`).replace(/[^a-zA-Z0-9._-]/g, '_');
                        const tmpPdfPath = path.join(GROUP_PDF_DIR, `jrd_grp_${Date.now()}_${safeName}`);
                        fs.writeFileSync(tmpPdfPath, buf);

                        setGroupPdf({
                            filePath: tmpPdfPath,
                            fileName: safeName,
                            sizeKb: Math.max(1, Math.round(buf.length / 1024))
                        });

                        const docCaption = String(docMsg.caption || '').trim();
                        if (docCaption) {
                            const aiReply = await askJrdAiBrain(`${docCaption} (Note: PDF file '${safeName}' is now staged and ready; use prepare_pdf_broadcast to preview recipients before asking confirmation.)`, null);
                            await sendAiBoxReply(jid, { text: `🤖 *JRD AI:*\n${aiReply}` });
                        } else {
                            await sendAiBoxReply(jid, {
                                text: `🤖 *JRD AI:*\n📄 PDF फ़ाइल *\`${safeName}\`* (${Math.max(1, Math.round(buf.length / 1024))} KB) सेव कर ली गई है सर।\nबताइए यह किस **क्लास** या **टीचर्स** को भेजनी है?`
                            });
                        }
                    } catch (pdfErr) {
                        console.error('❌ Group PDF Error:', pdfErr.message);
                        await sendAiBoxReply(jid, { text: `⚠️ PDF सेव करने में त्रुटि: ${pdfErr.message}` });
                    } finally {
                        setTimeout(() => { isAiBusy = false; }, 1500);
                    }
                    return;
                }
                const isAudio = !!msg.message.audioMessage;
                if (!rawText && !isAudio) return;

                isAiBusy = true;
                try {
                    try { await sock.sendPresenceUpdate('composing', jid); } catch (e) {}
                    let audioBase64 = null;
                    if (isAudio) {
                        const buf = await downloadMediaMessage(msg, 'buffer', {}, { logger: pino({ level: 'silent' }) });
                        if (!buf || buf.length < 100) throw new Error('वॉइस नोट डाउनलोड नहीं हो सका');
                        audioBase64 = buf.toString('base64');
                    }

                    const aiReply = await askJrdAiBrain(rawText, audioBase64);
                    try { await sock.sendPresenceUpdate('paused', jid); } catch (e) {}
                    await sendAiBoxReply(jid, { text: `🤖 *JRD AI:*\n${aiReply}` });

                    const voiceBuf = await generateHindiVoiceNote(aiReply);
                    if (voiceBuf) {
                        await new Promise(res => setTimeout(res, 1000));
                        await sendAiBoxReply(jid, { audio: voiceBuf, mimetype: 'audio/ogg; codecs=opus', ptt: true });
                    }
                } catch (aiErr) {
                    console.error('❌ AI Group Handler Error:', aiErr.message);
                    await sendAiBoxReply(jid, { text: `⚠️ AI त्रुटि: ${aiErr.message}` });
                } finally {
                    setTimeout(() => { isAiBusy = false; }, 2000);
                }
                return;
            }
            // 🛑 1. MANAGER STOP / START CONTROL (केवल आपके स्वयं भेजने पर - रजिस्टर्ड व अनरजिस्टर्ड सभी पर लागू)
            if (msg.key.fromMe) {
                const link = lowerText.match(/^!link\s+([6-9]\d{9})$/);
                if (link) {
                    saveLidPhoneMapping(jid, link[1]);
                    await sendReply(jid, `✅ आपका नंबर विद्यालय द्वारा सत्यापित कर दिया गया है। मेन्यू हेतु *Hi* भेजें।`);
                    return;
                }
                if (lowerText === 'stop') {
                    pausedChats.set(jid, Date.now() + PAUSE_DURATION_MS);
                    await sendReply(jid, `⏸️ *ऑटो-हेल्पलाइन सेवा 45 मिनट के लिए रोकी गई है।*\nअब आप सीधे विद्यालय प्रबंधन से संवाद कर सकते हैं।\n_(पुनः चालू करने हेतु *START* लिखें)_`);
                    return;
                }
                if (lowerText === 'start') {
                    if (pausedChats.has(jid)) {
                        pausedChats.delete(jid);
                        await sendReply(jid, `▶️ *ऑटो-हेल्पलाइन सेवा पुनः सक्रिय कर दी गई है।*\nमुख्य मेन्यू देखने हेतु *Hi* लिखें।`);
                    }
                    return;
                }
                return; // आपके किसी भी सामान्य चैट मैसेज पर बॉट नहीं बोलेगा
            }

            // ⏸️ 2. यदि यह चैट STOP मोड में है, तो चैट/मेन्यू रिप्लाई बंद रखें (ज़रूरी स्कूल अलर्ट चलते रहेंगे)
            if (pausedChats.has(jid)) {
                const expiryTime = pausedChats.get(jid);
                if (Date.now() < expiryTime) {
                    return; // अभी 45 मिनट पूरे नहीं हुए हैं, चैट मेन्यू चुप रहेगा
                } else {
                    pausedChats.delete(jid); // 45 मिनट पूरे होते ही अपने आप सामान्य हो जाएगा
                }
            }

            try { await sock.readMessages([msg.key]); } catch (e) {}

            const senderPhone = await extractGuardianPhone(jid, msg);
            console.log(`📱 संदेश प्राप्त | नंबर: [${senderPhone || 'अज्ञात'}] | पाठ: "${rawText}"`);

            if (!senderPhone) {
                // 🔒 कोई भी नंबर टाइप करके दूसरे का डेटा न देख सके
                if (isMenuWord) {
                    await sendReply(jid, `🙏 *नमस्ते!*\n\nसुरक्षा कारणों से आपका नंबर स्वतः पहचाना नहीं जा सका। कृपया विद्यालय कार्यालय से अपना नंबर सत्यापित कराएँ।`);
                }
                return;
            }

            // 🎯 1. SABSE PEHLE DATABASE ROLE CHECK KAREIN
            const userData = await checkRegisteredNumber(senderPhone);
            const role = userData.role;

            if (role === 'error') {
                await sendReply(jid, `⚠️ अभी सत्यापन में समस्या आ रही है। कृपया थोड़ी देर बाद पुनः प्रयास करें।`);
                return;
            }

            // 🚫 2. UNREGISTERED NUMBER
            if (role === 'unregistered') {
                if (rawText === '1') {
                    await sendReply(jid, `📝 *नया प्रवेश प्रारंभ (सत्र 2026-27)*\n🏫 *J.R.D. Public School, मरुई, वाराणसी*\n━━━━━━━━━━━━━━━━━━━━━━━\n• संस्कारयुक्त एवं उच्च स्तरीय डिजिटल शिक्षा\n• कंप्यूटर लैब एवं योग्य शिक्षक वृन्द\n\n📞 *प्रवेश हेतु विद्यालय कार्यालय में संपर्क करें।*`);
                    return;
                }
                if (rawText === '2') {
                    await sendReply(jid, `⏰ *स्कूल समय सारणी*\n🏫 *J.R.D. Public School*\n━━━━━━━━━━━━━━━━━━━━━━━\n⏱ *समय:* प्रातः 07:30 AM से दोपहर 01:30 PM तक\n📅 *दिन:* सोमवार से शनिवार\n\n_नोट: कृपया बच्चों को समय से पूर्ण गणवेश (Uniform) में भेजें।_`);
                    return;
                }
                if (rawText === '3') {
                    await sendReply(jid, `👑 *प्रबंधकीय संदेश*\n🏫 *J.R.D. Public School Management*\n━━━━━━━━━━━━━━━━━━━━━━━\n✨ *संस्थापक:* श्री बंशगोपाल वर्मा जी\n✨ *प्रबंधक:* डॉ. बंशलाल जी\n\n> *"हम प्रत्येक बच्चे के सर्वांगीण विकास एवं उज्ज्वल भविष्य के लिए समर्पित हैं।"*`);
                    return;
                }
                if (rawText === '4') {
                    await sendReply(jid, `📍 *विद्यालय लोकेशन:*\nJ.R.D. Public School, ग्राम व पोस्ट - मरुई, चोलापुर, जिला - वाराणसी (उ.प्र.) - 221208\n\n🗺 *गूगल मैप्स पर ढूँढें:*\nGoogle Maps पर खोजें: *JRD Public School Marui Varanasi*`);
                    return;
                }

                if (!isMenuWord) return;
                await sendReply(jid, `🏫 *J.R.D. PUBLIC SCHOOL, मरुई (वाराणसी)*\n━━━━━━━━━━━━━━━━━━━━━━━\n🙏 डिजिटल हेल्पलाइन में आपका स्वागत है!\n\nआपका मोबाइल नंबर (*${senderPhone}*) विद्यालय रिकॉर्ड में पंजीकृत नहीं है।\nकृपया विद्यालय कार्यालय में संपर्क करें।\n\nनए प्रवेश हेतु विकल्प संख्या भेजें:\n1️⃣ प्रवेश जानकारी\n2️⃣ स्कूल टाइमिंग\n3️⃣ प्रबंधक संदेश\n4️⃣ लोकेशन`);
                return;
            }

            // 👨‍🏫 3. TEACHER SECTION (Attendance 1/2 + ID Password 3)
            if (role === 'teacher') {
                const now = new Date();
                const currentMonth = now.getMonth() + 1;
                const currentYear = now.getFullYear();

                let lastMonth = currentMonth - 1;
                let lastYear = currentYear;
                if (lastMonth === 0) {
                    lastMonth = 12;
                    lastYear = currentYear - 1;
                }

                const monthNames = [
                    "", "जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून",
                    "जुलाई", "अगस्त", "सितम्बर", "अक्टूबर", "नवम्बर", "दिसम्बर"
                ];

                if (rawText === '1') {
                    await sendTeacherAttendanceSummary(jid, senderPhone, currentMonth, currentYear, monthNames[currentMonth]);
                    return;
                }

                if (rawText === '2') {
                    await sendTeacherAttendanceSummary(jid, senderPhone, lastMonth, lastYear, monthNames[lastMonth]);
                    return;
                }

                if (rawText === '3' || lowerText === 'id' || lowerText === 'password' || lowerText === 'pass') {
                    const tName = userData.name || userData.teacher_name || 'शिक्षक';
                    const tId = userData.teacher_id || userData.username || userData.id || 'N/A';
                    const tPass = userData.password || userData.pass || 'N/A';
                    const tPost = userData.designation || userData.post || userData.subject || 'अध्यापक';

                    const credMessage = `🏫 *J.R.D. PUBLIC SCHOOL, मरुई*\n` +
                        `🔐 *आधिकारिक शिक्षक लॉगिन विवरण (LOGIN CREDENTIALS)*\n` +
                        `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                        `👤 *शिक्षक का नाम:* ${tName}\n` +
                        `💼 *पद (Designation):* ${tPost}\n` +
                        `🆔 *Login ID / Username:* \`${tId}\`\n` +
                        `🔑 *Password:* \`${tPass}\`\n` +
                        `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                        `🌐 *लॉगिन पोर्टल लिंक:*\nhttps://jrdschool.online/teacherlive.html\n\n` +
                        `⚠️ _सुरक्षा चेतावनी: अपना पासवर्ड किसी के साथ साझा न करें।_`;

                    await sendReply(jid, credMessage);
                    return;
                }
const tNameCare = String(userData.name || userData.teacher_name || 'शिक्षक').trim();
                const hasActiveCareChat = !!(
                    teacherCareSessions.get(tNameCare) &&
                    (Date.now() - teacherCareSessions.get(tNameCare).updatedAt) < TEACHER_CARE_TTL_MS
                );
                const isTeacherAudio = !!msg.message?.audioMessage;
                const isMenuCommand = ['1', '2', '3', 'hi', 'hello', 'hii', 'नमस्ते', 'menu', 'id', 'password', 'pass'].includes(lowerText);

                if (!isMenuCommand && (isTeacherLeaveOrHealthContext_(rawText) || isTeacherAudio || hasActiveCareChat)) {
                    let audioB64 = null;
                    if (isTeacherAudio) {
                        const buf = await downloadMediaMessage(msg, 'buffer', {}, { logger: pino({ level: 'silent' }) });
                        if (buf && buf.length > 100) audioB64 = buf.toString('base64');
                    }

                    const officialCareMsg = await generateDynamicOfficialTeacherMessage_(userData, rawText, audioB64);
                    await sendReply(jid, officialCareMsg);

                    if (aiGroupJid && sock && isBotReady) {
                        await sendAiBoxReply(aiGroupJid, {
                            text: `📢 *Teacher Care / Leave Thread:*\n• *शिक्षक:* ${tNameCare} (\`${senderPhone}\`)\n• *संदेश:* "${rawText || '[Voice Note]'}"`
                        });
                    }
                    return;
                }
                if (!isMenuWord) return;
                const teacherMenu = `🏫 *J.R.D. PUBLIC SCHOOL (शिक्षक डेस्क)*\n` +
                    `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                    `🙏 नमस्ते *${userData.name || 'शिक्षक'}* जी! आपका स्वागत है।\n\n` +
                    `🔗 *शिक्षक लाइव पोर्टल:*\nhttps://jrdschool.online/teacherlive.html\n\n` +
                    `📋 *सुविधा हेतु विकल्प चुनें:*\n` +
                    `1️⃣ *चालू माह (${monthNames[currentMonth]}) की उपस्थिति*\n` +
                    `2️⃣ *पिछले माह (${monthNames[lastMonth]}) की उपस्थिति*\n` +
                    `3️⃣ *मेरी लॉगिन ID एवं Password देखें*\n\n` +
                    `👉 _कृपया केवल **1**, **2** या **3** लिखकर भेजें।_`;

                await sendReply(jid, teacherMenu);
                return;
            }

            // 👨‍👩‍👧 4. GUARDIAN SECTION (Fully Dynamic Singular/Plural Menu + Fees + Credentials + #Name/Enroll + APK)
            if (role === 'guardian') {
                const registeredStudents = Array.isArray(userData.students) ? userData.students : [];
                const isMultiChild = registeredStudents.length > 1;

                // विकल्प 1: बच्चे/सभी बच्चों की प्रोफाइल एवं फीस बकाया देखें
                if (rawText === '1' || lowerText === 'fee' || lowerText === 'fees' || lowerText === 'profile') {
                    try {
                        await sendReply(jid, `⏳ आपके पंजीकृत नंबर से जुड़े ${isMultiChild ? 'सभी विद्यार्थियों' : 'विद्यार्थी'} का विवरण निकाला जा रहा है, कृपया प्रतीक्षा करें...`);
                        // 🎯 हर पंजीकृत बच्चे का कार्ड अलग-अलग enrolment से निकालो (Apps Script 'ALL' पर निर्भर नहीं)
                        if (registeredStudents.length > 0) {
                            let sentAny = false;
                            for (const rs of registeredStudents) {
                                try {
                                    const rq = encodeURIComponent(rs.enrolment || rs.name || '');
                                    const r1 = await axios.get(`${GOOGLE_SCRIPT_URL}?action=get_student&phone=${senderPhone}&query=${rq}`, { timeout: 15000 });
                                    const d1 = r1.data || {};
                                    if (d1.status === 'success' && d1.data) {
                                        await sendStudentProfileCard(jid, d1.data);
                                        sentAny = true;
                                    }
                                } catch (e1) { console.error('Child card fetch error:', e1.message); }
                            }
                            if (sentAny) return;
                        }
                        const apiUrl = `${GOOGLE_SCRIPT_URL}?action=get_student&phone=${senderPhone}&query=ALL`;
                        const response = await axios.get(apiUrl, { timeout: 15000 });
                        const resData = response.data || {};

                        if (resData.status === 'success') {
                            const studentsList = Array.isArray(resData.students) ? resData.students : (resData.data ? [resData.data] : []);
                            if (studentsList.length > 0) {
                                for (const st of studentsList) {
                                    await sendStudentProfileCard(jid, st);
                                }
                                return;
                            }
                        }
                        await sendReply(jid, `⚠️ आपके मोबाइल नंबर (*${senderPhone}*) से वर्तमान सत्र (2026-27) में कोई छात्र प्रोफाइल नहीं मिली। कृपया विद्यालय कार्यालय में संपर्क करें।`);
                    } catch (err) {
                        console.error('Guardian Profile Fetch Error:', err.message);
                        await sendReply(jid, `⚠️ विवरण प्राप्त करने में तकनीकी समस्या आई है। कृपया थोड़ी देर बाद प्रयास करें।`);
                    }
                    return;
                }

                // विकल्प 2: बच्चे/सभी बच्चों की लॉगिन ID एवं Password देखें
                if (rawText === '2' || lowerText === 'id' || lowerText === 'password' || lowerText === 'pass' || lowerText === 'login') {
                    try {
                        let studentsList = registeredStudents;
                        if (studentsList.length === 0) {
                            const apiUrl = `${GOOGLE_SCRIPT_URL}?action=get_student&phone=${senderPhone}&query=ALL`;
                            const response = await axios.get(apiUrl, { timeout: 15000 });
                            const resData = response.data || {};
                            if (resData.status === 'success') {
                                studentsList = Array.isArray(resData.students) ? resData.students : (resData.data ? [resData.data] : []);
                            }
                        }

                        if (studentsList.length > 0) {
                            let credMsg = `🏫 *J.R.D. PUBLIC SCHOOL, मरुई*\n` +
                                `🔐 *आधिकारिक छात्र लॉगिन विवरण (STUDENT LOGIN)*\n` +
                                `━━━━━━━━━━━━━━━━━━━━━━━\n`;

                            studentsList.forEach((st, idx) => {
                                const sName = st.name || st.student_name || 'विद्यार्थी';
                                const sClass = st.class || st.class_name || 'N/A';
                                const sId = st.enrolment || st.enroll || 'N/A';
                                const sPass = st.password || st.student_pass || 'jrd123';
                                credMsg += `👤 *विद्यार्थी ${studentsList.length > 1 ? (idx + 1) : ''}:* *${sName}*\n` +
                                    `🏫 *कक्षा:* ${sClass}\n` +
                                    `🆔 *Login ID (Enrolment):* \`${sId}\`\n` +
                                    `🔑 *Password:* \`${sPass}\`\n` +
                                    `━━━━━━━━━━━━━━━━━━━━━━━\n`;
                            });

                            credMsg += `🌐 *छात्र लॉगिन पोर्टल लिंक:*\nhttps://jrdschool.online/studentdemo.html\n\n` +
                                `⚠️ _सुरक्षा चेतावनी: कृपया अपनी लॉगिन जानकारी सुरक्षित रखें।_`;

                            await sendReply(jid, credMsg);
                        } else {
                            await sendReply(jid, `⚠️ आपके नंबर से जुड़ा कोई छात्र लॉगिन रिकॉर्ड नहीं मिला। कृपया विद्यालय कार्यालय में संपर्क करें।`);
                        }
                    } catch (err) {
                        console.error('Student Login Fetch Error:', err.message);
                        await sendReply(jid, `⚠️ लॉगिन विवरण प्राप्त करने में समस्या आई है। कृपया पुनः प्रयास करें।`);
                    }
                    return;
                }

                // विकल्प 3: स्कूल टाइमिंग
                if (rawText === '3') {
                    await sendReply(jid, `⏰ *स्कूल समय सारणी*\n🏫 *J.R.D. Public School*\n━━━━━━━━━━━━━━━━━━━━━━━\n⏱ *समय:* प्रातः 07:30 AM से दोपहर 01:30 PM तक\n📅 *दिन:* सोमवार से शनिवार\n\n_नोट: कृपया बच्चों को समय से पूर्ण गणवेश (Uniform) में भेजें।_`);
                    return;
                }

                // विकल्प 4: नया प्रवेश एवं प्रबंधक संदेश
                if (rawText === '4') {
                    await sendReply(jid, `📝 *नया प्रवेश प्रारंभ (सत्र 2026-27)*\n🏫 *J.R.D. Public School, मरुई, वाराणसी*\n━━━━━━━━━━━━━━━━━━━━━━━\n• संस्कारयुक्त एवं उच्च स्तरीय डिजिटल शिक्षा\n• कंप्यूटर लैब एवं योग्य शिक्षक वृन्द\n\n👑 *प्रबंधकीय संदेश:*\n✨ *संस्थापक:* श्री बंशगोपाल वर्मा जी\n✨ *प्रबंधक:* डॉ. बंशलाल जी\n> *"हम प्रत्येक बच्चे के सर्वांगीण विकास एवं उज्ज्वल भविष्य के लिए समर्पित हैं।"*\n\n📞 *प्रवेश हेतु विद्यालय कार्यालय में संपर्क करें।*`);
                    return;
                }

                // विकल्प 5: विद्यालय लोकेशन
                if (rawText === '5') {
                    await sendReply(jid, `📍 *विद्यालय लोकेशन:*\nJ.R.D. Public School, ग्राम व पोस्ट - मरुई, चोलापुर, जिला - वाराणसी (उ.प्र.) - 221208\n\n🗺 *गूगल मैप्स पर ढूँढें:*\nGoogle Maps पर खोजें: *JRD Public School Marui Varanasi*`);
                    return;
                }

                // विकल्प 6: स्कूल मोबाइल ऐप (Android APK) डिलीवरी इंजन
                if (rawText === '6' || lowerText === 'app' || lowerText === 'apk') {
                    try {
                        await sendReply(jid, `📲 *J.R.D. Public School Official App* भेजा जा रहा है, कृपया प्रतीक्षा करें...`);
                        const localApkPath = path.join(__dirname, 'JRD_School.apk');
                        const apkCaption = `📱 *J.R.D. PUBLIC SCHOOL — OFFICIAL ANDROID APP*\n` +
                            `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                            `✅ इस ऐप के माध्यम से आप घर बैठे बच्चे की लाइव उपस्थिति, फीस बकाया, डिजिटल रसीद और परीक्षा परिणाम देख सकते हैं।\n\n` +
                            `🌐 *वेब पोर्टल:* https://jrdschool.online/studentdemo.html\n` +
                            `_(इंस्टॉल करने हेतु फाइल पर क्लिक करें और 'Install from Unknown Sources' की अनुमति दें)_`;

                        if (fs.existsSync(localApkPath)) {
                            await sock.sendMessage(jid, {
                                document: fs.readFileSync(localApkPath),
                                mimetype: 'application/vnd.android.package-archive',
                                fileName: 'JRD_Public_School.apk',
                                caption: apkCaption
                            });
                        } else if (APK_DOWNLOAD_URL && APK_DOWNLOAD_URL.startsWith('http') && !APK_DOWNLOAD_URL.includes('आपका-यूजरनेम')) {
                            await sock.sendMessage(jid, {
                                document: { url: APK_DOWNLOAD_URL },
                                mimetype: 'application/vnd.android.package-archive',
                                fileName: 'JRD_Public_School.apk',
                                caption: apkCaption
                            });
                        } else {
                            await sendReply(jid, `📲 *J.R.D. Public School App & Portal*\n\n🌐 *सीधा पोर्टल लिंक:* https://jrdschool.online/studentdemo.html\n_(ऐप फ़ाइल सर्वर पर अपडेट हो रही है, तब तक ऊपर दिए गए लिंक से सभी सेवाएँ उपयोग करें)_`);
                        }
                    } catch (apkErr) {
                        console.error('❌ APK Send Error:', apkErr.message);
                        await sendReply(jid, `⚠️ ऐप फ़ाइल भेजने में तकनीकी समस्या आई। कृपया सीधा पोर्टल लिंक उपयोग करें:\nhttps://jrdschool.online/studentdemo.html`);
                    }
                    return;
                }

                // 🔍 किसी एक खास बच्चे का विवरण देखना (#नाम या Enrolment No. द्वारा)
                const isGreeting = isMenuWord;
                const isExactEnrollMatch = lowerText.length > 0 && registeredStudents.some(st => String(st.enrolment || '').trim().toLowerCase() === lowerText);

                if (!isGreeting && (rawText.startsWith('#') || isExactEnrollMatch)) {
                    const searchQuery = rawText.replace(/#/g, '').trim();
                    try {
                        const apiUrl = `${GOOGLE_SCRIPT_URL}?action=get_student&phone=${senderPhone}&query=${encodeURIComponent(searchQuery)}`;
                        const response = await axios.get(apiUrl, { timeout: 12000 });
                        const resData = response.data || {};
                        if (resData.status === 'success' && resData.data) {
                            await sendStudentProfileCard(jid, resData.data);
                        } else {
                            await sendReply(jid, `❌ *रिकॉर्ड नहीं मिला*\n\nछात्र विवरण *"${searchQuery}"* आपके पंजीकृत मोबाइल नंबर से जुड़ा नहीं मिला।\n\n${isMultiChild ? 'सभी बच्चों' : 'बच्चे'} की जानकारी देखने के लिए केवल **1** लिखकर भेजें।`);
                        }
                    } catch (e) {}
                    return;
                }
           // 🤖 SECURE GUARDIAN AI (Voice Note + Natural Hindi/English Questions)
                const isGuardianAudio = !!msg.message.audioMessage;
                const isNoiseMsg = ['ok', 'okay', 'thanks', 'thank you', 'thnx', 'धन्यवाद', 'शुक्रिया', 'ठीक है', 'जी', 'hmm', '👍', '🙏'].includes(lowerText);
                const shouldRunGuardianAi = GROQ_API_KEY && !isGreeting && !isNoiseMsg && (isGuardianAudio || rawText.length >= 4);

                if (shouldRunGuardianAi) {
                    if (guardianBusySet.has(jid)) return;
                    if (!checkGuardianQuota_(senderPhone)) {
                        await sendReply(jid, `🙏 आदरणीय अभिभावक जी, आज के स्मार्ट AI सवालों की सीमा पूरी हो गई है।\nकृपया सीधे मेन्यू विकल्प **1** (फीस), **2** (लॉगिन ID) या **3-6** का उपयोग करें।`);
                        return;
                    }

                    guardianBusySet.add(jid);
                    try {
                        try { await sock.sendPresenceUpdate('composing', jid); } catch (e) {}
                        let gAudioBase64 = null;
                        if (isGuardianAudio) {
                            const buf = await downloadMediaMessage(msg, 'buffer', {}, { logger: pino({ level: 'silent' }) });
                            if (!buf || buf.length < 100) throw new Error('Audio download failed');
                            gAudioBase64 = buf.toString('base64');
                        }

                        const gReply = await askGuardianSecureAi(rawText, gAudioBase64, senderPhone, registeredStudents);
                        try { await sock.sendPresenceUpdate('paused', jid); } catch (e) {}

                        if (gReply) {
                            await sendReply(jid, gReply);
                            // 🎙️ अगर गार्जियन ने वॉइस नोट भेजा है, तो Swara की हिंदी वॉइस में भी जवाब दें
                            if (isGuardianAudio) {
                                const vBuf = await generateHindiVoiceNote(gReply);
                                if (vBuf) {
                                    await new Promise(r => setTimeout(r, 1000));
                                    await sock.sendMessage(jid, { audio: vBuf, mimetype: 'audio/ogg; codecs=opus', ptt: true });
                                }
                            }
                            return;
                        }
                    } catch (gAiErr) {
                        console.error('❌ Guardian AI Error:', gAiErr.message);
                    } finally {
                        setTimeout(() => guardianBusySet.delete(jid), 2000);
                    }
                }
                // 🎯 DEFAULT DYNAMIC GUARDIAN MENU (1 बच्चा या 2+ बच्चों के अनुसार खुद भाषा बदलेगा)
                if (!isMenuWord && !shouldRunGuardianAi) return;
                const opt1Label = isMultiChild ? 'सभी बच्चों की प्रोफाइल एवं फीस बकाया देखें' : 'बच्चे की प्रोफाइल एवं फीस बकाया देखें';
                const opt2Label = isMultiChild ? 'सभी बच्चों की लॉगिन ID एवं Password देखें' : 'बच्चे की लॉगिन ID एवं Password देखें';

                let studentListBlock = '';
                let sampleName = '#Aditya';
                let sampleEnroll = '1024';

                if (registeredStudents.length > 0) {
                    sampleEnroll = registeredStudents[0].enrolment || '1024';
                    sampleName = `#${(registeredStudents[0].name || 'Aditya').split(' ')[0]}`;

                    if (isMultiChild) {
                        studentListBlock = `\n👨‍👧‍👦 *आपके नंबर से पंजीकृत विद्यार्थी:*\n`;
                        registeredStudents.forEach(st => {
                            studentListBlock += `• *${st.name}* (${st.class}) — Enrolment: \`${st.enrolment}\`\n`;
                        });
                    }
                }

                const guardianMenu = `🏫 *J.R.D. PUBLIC SCHOOL, मरुई (वाराणसी)*\n` +
                    `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                    `🙏 *अभिभावक डिजिटल सेवा केंद्र (Parent Desk)*\n` +
                    `नमस्ते आदरणीय अभिभावक जी! आपका स्वागत है।\n\n` +
                    `🔗 *छात्र लाइव पोर्टल:*\nhttps://jrdschool.online/studentdemo.html\n\n` +
                    `📋 *सुविधा हेतु विकल्प चुनें:*\n` +
                    `1️⃣ *${opt1Label}*\n` +
                    `2️⃣ *${opt2Label}*\n` +
                    `3️⃣ *स्कूल टाइमिंग (समय सारणी)*\n` +
                    `4️⃣ *नया एडमिशन (2026-27) एवं प्रबंधक संदेश*\n` +
                    `5️⃣ *विद्यालय लोकेशन (Google Map)*\n` +
                    `6️⃣ *स्कूल मोबाइल ऐप (APK) डाउनलोड करें*\n` +
                    `${studentListBlock}\n` +
                    `👉 _कृपया केवल **1**, **2**, **3**, **4**, **5** या **6** लिखकर भेजें।_\n\n` +
                    `🔎 *किसी एक बच्चे का विवरण देखने हेतु:*\n` +
                    `बच्चे का **नाम (# के साथ)** या **Enrolment No.** लिखकर भेजें _(उदा: *${sampleName}* या *${sampleEnroll}*)_\n\n` +
                    `_आपका नंबर पंजीकृत है ✅_`;

              await sendReply(jid, guardianMenu);
                return;
            }
                })();
            }
        });

    } catch (err) {
        isConnecting = false;
        console.error('❌ startBot त्रुटि:', err.message);
    }
}

// ====== NAYA: PAY NOW BUTTON HELPERS ======
function extractPayLink(text) {
    const m = String(text || '').match(/https?:\/\/[^\s]+\/pay\?[^\s]+/);
    return m ? m[0] : '';
}

async function sendPayNowButton(jid, studentName, amount, payLink) {
    const IM = proto.Message.InteractiveMessage;
    const content = {
        viewOnceMessage: { message: {
            messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
            interactiveMessage: IM.create({
                header: IM.Header.create({ title: '💳 FEE PAYMENT', subtitle: '', hasMediaAttachment: false }),
                body: IM.Body.create({
                    text: `👤 *${studentName}*\n💰 *देय राशि: ₹${amount}/-*\n\n👇 भुगतान हेतु नीचे *PAY NOW* दबाएँ।\n_(बटन न दिखे तो लिंक: ${payLink})_`
                }),
                footer: IM.Footer.create({ text: 'J.R.D. Public School, Marui' }),
                nativeFlowMessage: IM.NativeFlowMessage.create({
                    buttons: [{
                        name: 'cta_url',
                        buttonParamsJson: JSON.stringify({
                            display_text: '💳 PAY NOW',
                            url: payLink,
                            merchant_url: payLink
                        })
                    }]
                })
            })
        } }
    };
    const m = generateWAMessageFromContent(jid, content, { userJid: sock.user.id });
    await sock.relayMessage(jid, m.message, { messageId: m.key.id });
}

// ====== PURANA (bina badlaav): sendReply ======
async function sendReply(jid, text) {
    try {
        if (sock && isBotReady) {
            const sent = await sock.sendMessage(jid, { text });
            if (sent?.key?.id) {
                messageCache.set(sent.key.id, { conversation: text });
                if (messageCache.size > 500) messageCache.delete(messageCache.keys().next().value);
            }
        }
    } catch (err) {
        console.error('❌ उत्तर भेजने में त्रुटि:', err.message);
    }
}

// ====== PURANE CONSTANTS (bina badlaav) ======
const SCHOOL_UPI_ID = "sarveshverma3590@naviaxis";
const SCHOOL_PAYEE_NAME = "JRD Public School Marui";
const BOT_BASE_URL = "https://mp7k2cqazf71-production-noqbsigv.us-central1.suga.run";

function extractDueItemsForVoice_(rawDueText) {
    if (!rawDueText) return "";
    const lines = String(rawDueText)
        .replace(/<br\s*\/?>/gi, "\n")
        .split("\n")
        .map(l => l
            .replace(/[•✅❌⚠️🎉🚩🧾📊💳]/g, " ")
            .replace(/\(आंशिक बकाया\)|\(बकाया\)|\(आंशिक जमा\)/gi, " ")
            .replace(/₹/g, " ")
            .replace(/[*_`]/g, "")
            .replace(/\s+/g, " ")
            .trim()
        )
        .filter(l => l.length > 0 && !/सभी फ़ीस जमा|कोई बकाया नहीं/i.test(l));

    return lines.join(", ");
}

function buildFeeDueVoiceScript_({ studentName, className, grandDue, dueText }) {
    const sName = String(studentName || "विद्यार्थी").trim();
    const cName = String(className || "").trim();
    const classPart = cName ? `, कक्षा ${cName},` : ",";
    const amt = Math.round(parseFloat(grandDue) || 0);

    if (amt <= 0) {
        return `नमस्ते! आदरणीय अभिभावक जी, जे आर डी पब्लिक स्कूल मरुई से सादर प्रणाम। आपके प्रिय बच्चे ${sName}${classPart} की कोई फीस बकाया नहीं है। आप एक जागरूक नागरिक हैं और समय पर सहयोग करते हैं, इसके लिए हृदय से धन्यवाद!`;
    }

    const itemsSpoken = extractDueItemsForVoice_(dueText);
    const breakdownPart = itemsSpoken ? `जिसमें ${itemsSpoken} शामिल हैं — ` : "";

    return `नमस्ते! आदरणीय अभिभावक जी, जे आर डी पब्लिक स्कूल मरुई से विनम्र निवेदन है। आपके प्रिय बच्चे ${sName}${classPart} की फीस बकाया है, ${breakdownPart}कुल मिलाकर ${amt} रुपये देय हैं। कृपया विद्यालय में सही समय पर फीस जमा करें, क्योंकि आप ही के सहयोग से विद्यालय का वित्तीय संचालन और विकास कार्य आगे बढ़ता है तथा शिक्षकों का समय पर वेतन भी देना होता है। किसी भी जानकारी या व्यवस्था हेतु विद्यालय कार्यालय में संपर्क करें। धन्यवाद!`;
}

const PAY_LINK_SECRET = (process.env.PAY_LINK_SECRET || 'JRD_PAY_2026_LOCK').trim();

function buildGuardianPaymentAssets(student) {
    const currentDue = parseFloat(student.current_due) || 0;
    const oldDue = parseFloat(student.old_due) || 0;
    const grandDue = Math.round(parseFloat(student.grand_due) || (currentDue + oldDue));

    if (grandDue <= 0) return null;

    const enr = String(student.enrolment || '').trim();
    const rawName = String(student.name || 'Student').trim();
    const sig = crypto.createHmac('sha256', PAY_LINK_SECRET)
        .update(`${grandDue}|${enr}|${rawName}`)
        .digest('hex')
        .slice(0, 12);

    const payLink = `https://jrdschool.online/pay.php?a=${grandDue}&e=${encodeURIComponent(enr)}&n=${encodeURIComponent(rawName)}&k=${sig}`;

    const tn = encodeURIComponent(`${enr} ${rawName}`.trim());
    const upiLink = `upi://pay?pa=${encodeURIComponent(SCHOOL_UPI_ID)}&pn=${encodeURIComponent(SCHOOL_PAYEE_NAME)}&am=${grandDue}&cu=INR&tn=${tn}`;
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=420x420&margin=18&color=0F294A&bgcolor=FFFFFF&ecc=M&data=${encodeURIComponent(upiLink)}`;

    return { grandDue, payLink, qrUrl };
}

async function sendStudentProfileCard(jid, s) {
    const currentDue = parseFloat(s.current_due) || 0;
    const oldDue     = parseFloat(s.old_due) || 0;
    const grandDue   = parseFloat(s.grand_due) || (currentDue + oldDue);
    const totalPaid  = parseFloat(s.total_paid) || 0;
    const payAssets  = buildGuardianPaymentAssets(s);
    const stuUpper   = String(s.name || 'विद्यार्थी').toUpperCase();
    const todayDate  = new Date().toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });

    const statusBadge = grandDue > 0 ? '🔴 PAYMENT DUE' : '🟢 ALL DUES CLEARED';
    const paymentNoticeBlock = grandDue > 0
        ? `\n🔔 *Action Required:* कृपया शीघ्र शुल्क जमा कर डिजिटल रसीद प्राप्त करें।\n` +
          `📞 *Helpdesk:* किसी भी सहायता हेतु विद्यालय कार्यालय में संपर्क करें।\n`
        : `\n✨ *Thank You:* आपके पाल्य की सभी फीस समय पर जमा है। आपके सहयोग हेतु आभार!\n` +
          `📞 *Helpdesk:* किसी भी जानकारी हेतु विद्यालय कार्यालय में संपर्क करें।\n`;

    const replyMsg =
        `🏛️ *J.R.D. PUBLIC SCHOOL, MARUI*\n` +
        `_Official Digital ERP • Verified Student Statement_\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `📅 *Session:* ${s.session || '2026-27'}   |   🗓️ *Date:* ${todayDate}\n` +
        `📌 *Status:* *${statusBadge}*\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `👤 *STUDENT DETAILS*\n` +
        `• *Name:* *${stuUpper}*\n` +
        `• *Class:* *${s.class}* (${s.type || 'REGULAR'})\n` +
        `• *Enrolment ID:* \`${s.enrolment || 'N/A'}\`\n` +
        `• *Scholar No:* ${s.scholar_no || 'N/A'}  |  *Roll No:* ${s.roll_no || 'N/A'}\n` +
        `• *Father:* ${s.father || 'N/A'}\n` +
        `• *Mother:* ${s.mother || 'N/A'}\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `💼 *ACCOUNT & FEE LEDGER*\n\n` +
        `✅ *Total Paid:* *₹${totalPaid.toLocaleString('en-IN')}/-*\n` +
        `${s.paid_list || '• कोई जमा रिकॉर्ड दर्ज नहीं है'}\n\n` +
        `⚠️ *Pending Breakdown:*\n` +
        `${s.due_list || '• सभी शुल्क पूर्णतः जमा हैं 🎉'}\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `🧾 *BILLING SUMMARY*\n` +
        `• *Current Session Due:* ₹${currentDue.toLocaleString('en-IN')}\n` +
        `• *Previous Arrears (Old):* ₹${oldDue.toLocaleString('en-IN')}\n` +
        `───────────────────────\n` +
        `🚩 *NET PAYABLE AMOUNT: ₹${grandDue.toLocaleString('en-IN')}/-*\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━${paymentNoticeBlock}` +
        `🔒 _System-Generated Official Statement • J.R.D. Accounts Desk_`;

    // 1️⃣ Official Student Statement
    await sendReply(jid, replyMsg);

    // 2️⃣ Official Branded QR + One-Tap PAY NOW Link (एक ही मैसेज में)
    if (payAssets && grandDue > 0 && sock && isBotReady) {
        try {
            await new Promise(res => setTimeout(res, 1100));
            await sock.sendMessage(jid, {
                image: { url: payAssets.qrUrl },
                caption:
                    `🏛️ *J.R.D. PUBLIC SCHOOL — OFFICIAL FEE DESK*\n` +
                    `_Verified UPI Checkout • Instant Fee Settlement_\n` +
                    `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                    `👤 *Student:* *${stuUpper}* (${s.class || ''})\n` +
                    `🆔 *Enrolment:* \`${s.enrolment || 'N/A'}\`\n` +
                    `💰 *Payable Amount:* *₹${payAssets.grandDue.toLocaleString('en-IN')}/-*\n\n` +
                    `⚡ *PAY ONLINE IN 1 CLICK*\n` +
                    `_(Google Pay • PhonePe • Paytm • BHIM UPI)_\n` +
                    `👇 *Secure Payment Link:*\n${payAssets.payLink}\n\n` +
                    `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                    `📷 _या ऊपर दिए गए आधिकारिक QR कोड को किसी भी UPI ऐप से स्कैन करें।_\n` +
                    `🔒 _100% Verified School Account • J.R.D. Digital ERP_`
            });
        } catch (qrErr) {
            console.error('⚠️ Profile QR send error:', qrErr.message);
            await sendReply(
                jid,
                `🏛️ *J.R.D. PUBLIC SCHOOL — PAY NOW*\n` +
                `👤 *${stuUpper}* | 💰 *₹${payAssets.grandDue.toLocaleString('en-IN')}/-*\n` +
                `👇 *Pay via Google Pay / PhonePe / Paytm:*\n${payAssets.payLink}`
            );
        }
    }

    // 3️⃣ Hindi Voice Note (Swara Neural)
    if (sock && isBotReady) {
        try {
            await new Promise(res => setTimeout(res, 1400));
            const voiceScript = buildFeeDueVoiceScript_({
                studentName: s.name,
                className: s.class,
                grandDue: grandDue,
                dueText: (s.due_list || '') + (oldDue > 0 ? `\nपिछला बकाया ${oldDue} रुपये` : '')
            });
            const audioBuffer = await generateHindiVoiceNote(voiceScript);
            if (audioBuffer) {
                await sock.sendMessage(jid, { audio: audioBuffer, mimetype: 'audio/ogg; codecs=opus', ptt: true });
            }
        } catch (vErr) {
            console.error('⚠️ Profile voice send error:', vErr.message);
        }
    }
}
// 📄 BRANDED ADMISSION / PROMOTION PDF CERTIFICATE BUILDER
async function sendAdmissionOrPromotionPdf(jid, item) {
    return new Promise((resolve) => {
        try {
            const doc = new PDFDocument({ size: 'A4', margin: 30 });
            let buffers = [];

            doc.on('data', buffers.push.bind(buffers));
            doc.on('end', async () => {
                try {
                    const pdfBuffer = Buffer.concat(buffers);
                    const actionType = String(item.type || item.action || '').toUpperCase();
                    const isPromo = actionType.includes('PROMOT') || item.type === 'PROMOTION_CONFIRMATION' || item.action === 'PROMOTION_CONFIRMATION';

                    const title = isPromo ? 'Promotion_Certificate' : 'Admission_Confirmation';
                    const captionText = `🏫 *J.R.D. PUBLIC SCHOOL (MARUI, VARANASI)*\n📄 छात्र *${item.studentName || item.name || ''}* का आधिकारिक ${isPromo ? 'कक्षा पदोन्नति प्रमाण पत्र एवं स्वीकृत फ़ीस विवरण (Promotion Letter)' : 'प्रवेश पत्र एवं फ़ीस विवरण (Admission Form)'} PDF।`;

                    if (sock && isBotReady) {
                        await sock.sendMessage(jid, {
                            document: pdfBuffer,
                            mimetype: 'application/pdf',
                            fileName: `${title}_${safePdfText(item.studentName || item.name, 'Student')}.pdf`,
                            caption: captionText
                        });
                        console.log(`✅ ${isPromo ? 'प्रमोशन' : 'एडमिशन'} PDF सफलतापूर्वक प्रेषित!`);
                    }
                    resolve();
                } catch (e) {
                    console.error('❌ Admission/Promotion PDF Send Error:', e.message);
                    resolve();
                }
            });

            const actionType = String(item.type || item.action || '').toUpperCase();
            const isPromo = actionType.includes('PROMOT') || item.type === 'PROMOTION_CONFIRMATION' || item.action === 'PROMOTION_CONFIRMATION';
            const mainColor = isPromo ? '#0F766E' : '#1A365D';

            doc.save();
            doc.rotate(-30, { origin: [doc.page.width / 2, doc.page.height / 2] });
            doc.fillColor(mainColor).fillOpacity(0.03).fontSize(38).font('Helvetica-Bold');
            doc.text('J.R.D. PUBLIC SCHOOL', doc.page.width / 2 - 220, doc.page.height / 2 - 20, { align: 'center' });
            doc.restore();

            doc.rect(15, 15, doc.page.width - 30, doc.page.height - 30).lineWidth(2).strokeColor(mainColor).stroke();
            doc.rect(19, 19, doc.page.width - 38, doc.page.height - 38).lineWidth(0.5).strokeColor(mainColor).stroke();

            doc.rect(25, 25, doc.page.width - 50, 65).fillColor(mainColor).fill();
            doc.fillColor('#FFFFFF').fontSize(22).font('Helvetica-Bold').text('J.R.D. PUBLIC SCHOOL', 25, 34, { align: 'center' });
            doc.fontSize(8.5).font('Helvetica').text('Gram & Post - Marui, Cholapur, Varanasi (U.P.) - 221208', 25, 59, { align: 'center' });
            doc.fontSize(8).font('Helvetica-Bold').text('UDISE CODE: 09670804504 | BOARD: BASIC SHIKSHA PARISHAD U.P.', 25, 71, { align: 'center' });

            doc.rect(25, 100, doc.page.width - 50, 24).fillColor('#F1F5F9').fill();
            doc.fillColor(mainColor).fontSize(10.5).font('Helvetica-Bold').text(
                isPromo ? 'OFFICIAL CLASS PROMOTION CERTIFICATE & APPROVED FEE STRUCTURE (2026-27)' : 'OFFICIAL ADMISSION CONFIRMATION SLIP & FEE STRUCTURE (2026-27)',
                25, 107, { align: 'center' }
            );

            const gridTop = 135;
            doc.rect(25, gridTop, doc.page.width - 50, 140).lineWidth(0.5).strokeColor('#CBD5E1').stroke();

            let rowY = gridTop + 8;
            const drawRow = (label, value, isBoldVal = false) => {
                doc.font('Helvetica-Bold').fontSize(9).fillColor('#475569').text(label, 35, rowY);
                doc.font(isBoldVal ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5).fillColor(isBoldVal ? mainColor : '#0F172A').text(safePdfText(value, 'N/A'), 220, rowY);
                doc.moveTo(25, rowY + 15).lineTo(doc.page.width - 25, rowY + 15).strokeColor('#E2E8F0').stroke();
                rowY += 21;
            };

            const classDisplayVal = (isPromo && item.fromClass) 
                ? `${item.fromClass}  ->  ${item.className || item.class}` 
                : (item.className || item.class || 'N/A');

            drawRow('Student Full Name :', item.studentName || item.name, true);
            drawRow("Father's Name :", item.fatherName || item.father);
            drawRow("Mother's Name :", item.motherName || item.mother);
            drawRow('Scholar / Enrollment No (SR) :', item.scholarNo || item.scholar_no || item.enroll, true);
            drawRow(isPromo ? 'Promoted Class :' : 'Allocated Class :', classDisplayVal, true);
            drawRow('Category / Student Type :', item.studentType || (isPromo ? 'PROMOTED (OLD)' : 'NEW ADMISSION'));

            const feeTop = gridTop + 152;
            doc.rect(25, feeTop, doc.page.width - 50, 20).fillColor(mainColor).fill();
            doc.fillColor('#FFFFFF').fontSize(10).font('Helvetica-Bold').text('APPROVED SESSION FEE BREAKDOWN (2026-27)', 35, feeTop + 5);

            let feeY = feeTop + 24;
            doc.rect(25, feeY, doc.page.width - 50, 18).fillColor('#F1F5F9').fill();
            doc.fillColor('#0F172A').fontSize(9).font('Helvetica-Bold');
            doc.text('Fee Component', 35, feeY + 4);
            doc.text('Approved Amount', doc.page.width - 160, feeY + 4, { align: 'right' });
            feeY += 20;

            let totalFeeSum = 0;
            const addFeeRow = (label, amt) => {
                if (!amt || parseFloat(amt) <= 0) return;
                let numAmt = parseFloat(amt);
                totalFeeSum += numAmt;
                doc.font('Helvetica').fontSize(9).fillColor('#334155').text(label, 35, feeY);
                doc.font('Helvetica-Bold').fontSize(9).fillColor('#0F172A').text(`Rs. ${numAmt.toLocaleString('en-IN')}/-`, doc.page.width - 160, feeY, { align: 'right' });
                doc.moveTo(25, feeY + 14).lineTo(doc.page.width - 25, feeY + 14).strokeColor('#E2E8F0').stroke();
                feeY += 18;
            };

           let feeStruct = item.feeStructure || {};
            let mSingle = parseFloat(feeStruct.monthly_fee || item.monthlyFee || 0);
            let mTotal = parseFloat(feeStruct.monthly_total || (mSingle * 12) || 0);

            if (mTotal > 0) addFeeRow(`Tuition Fee (Monthly: Rs.${mSingle} x 12 Months)`, mTotal);
            addFeeRow('Admission Fee', feeStruct.admission_fee || item.admission_fee);
            addFeeRow('Registration Fee', feeStruct.registration_fee || item.registration_fee);
            addFeeRow('Class Change Fee', feeStruct.class_change_fee || item.class_change_fee);
            addFeeRow('Half Yearly Exam Fee', feeStruct.half_yearly_exam_fee || item.half_yearly_exam_fee);
            addFeeRow('Annual Exam Fee', feeStruct.annual_exam_fee || item.annual_exam_fee);
            addFeeRow('Practical Exam Fee', feeStruct.practical_fee || item.practical_fee);
            addFeeRow('Board Exam Fee', feeStruct.board_fee || item.board_fee);
            addFeeRow('Admit Card Fee', feeStruct.admit_card_fee || item.admit_card_fee);

            let grandTotalAmt = parseFloat(feeStruct.grand_total || item.totalAmount || totalFeeSum || 0);
            doc.rect(25, feeY, doc.page.width - 50, 22).fillColor('#E0E7FF').fill();
            doc.fillColor(mainColor).fontSize(10).font('Helvetica-Bold');
            doc.text('TOTAL APPROVED ANNUAL FEE :', 35, feeY + 6);
            doc.text(`Rs. ${grandTotalAmt.toLocaleString('en-IN')}/-`, doc.page.width - 160, feeY + 6, { align: 'right' });

            const footerY = doc.page.height - 115;
            doc.rect(25, footerY, doc.page.width - 50, 36).fillColor('#F8FAFC').fill();
            doc.fillColor('#334155').fontSize(8).font('Helvetica-Oblique').text(
                isPromo 
                ? 'Declaration: Hearty congratulations on your promotion! Please adhere to the approved fee structure and official guidelines for session 2026-27.'
                : 'Declaration: Welcome to J.R.D. Public School family! Please adhere to the approved fee structure and official school guidelines for session 2026-27.',
                32, footerY + 8, { width: doc.page.width - 64, align: 'justify' }
            );

            const sigY = doc.page.height - 55;
            doc.fillColor('#0F172A').fontSize(8.5).font('Helvetica-Bold');
            doc.text('Parent / Guardian Signature', 35, sigY);
            doc.text('Admission In-Charge', 240, sigY);
            doc.text('Principal / Official Seal', doc.page.width - 150, sigY, { align: 'right' });

            doc.end();
        } catch (err) {
            console.error('❌ Admission/Promotion PDF Build Error:', err.message);
            resolve();
        }
    });
}

function buildBrandedFeePdfDoc(doc, data, opts) {
    const headerColor = opts.headerColor || '#1A365D';
    const bandLabel = opts.bandLabel || 'OFFICIAL FEE STATEMENT';

    doc.rect(10, 10, doc.page.width - 20, doc.page.height - 20).lineWidth(1.5).stroke(headerColor);
    doc.rect(13, 13, doc.page.width - 26, doc.page.height - 26).lineWidth(0.5).stroke(headerColor);

    doc.rect(20, 20, doc.page.width - 40, 55).fill(headerColor);
    doc.fillColor('#FFFFFF').fontSize(15).font('Helvetica-Bold').text('J.R.D. PUBLIC SCHOOL', 20, 28, { align: 'center' });
    doc.fontSize(8.5).font('Helvetica').text('Marui, Varanasi (U.P.) - 221208 | UDISE: 09670804504', 20, 48, { align: 'center' });

    doc.fillColor('#000000');
    doc.rect(20, 80, doc.page.width - 40, 20).fill('#E2E8F0');
    doc.fillColor(headerColor).fontSize(9.5).font('Helvetica-Bold').text(bandLabel, 20, 85, { align: 'center' });

    const metaTop = 108;
    doc.rect(20, metaTop, doc.page.width - 40, 70).lineWidth(0.5).stroke('#CBD5E1');

    doc.fillColor('#334155').fontSize(8.5).font('Helvetica-Bold');
    doc.text(`Student Name: `, 28, metaTop + 8);
    doc.font('Helvetica').text(`${safePdfText(data.name || data.studentName, 'STUDENT')}`, 100, metaTop + 8);

    doc.font('Helvetica-Bold').text(`Class & Sec  : `, 28, metaTop + 25);
    doc.font('Helvetica').text(`${data.className || 'N/A'}`, 100, metaTop + 25);

    doc.font('Helvetica-Bold').text(`Enrolment    : `, 28, metaTop + 42);
    doc.font('Helvetica').text(`${safePdfText(data.scholarNo || data.rid, 'N/A')}`, 100, metaTop + 42);

    const rightX = doc.page.width / 2 + 10;
    doc.font('Helvetica-Bold').text(`Session : `, rightX, metaTop + 8);
    doc.font('Helvetica').text(`${safePdfText(data.session, '2026-27')}`, rightX + 45, metaTop + 8);

    doc.font('Helvetica-Bold').text(`Status  : `, rightX, metaTop + 25);
    doc.fillColor('#15803D').font('Helvetica-Bold').text(`${opts.statusLabel || 'DUE'}`, rightX + 45, metaTop + 25);

    doc.fillColor('#334155').font('Helvetica-Bold').text(`Date    : `, rightX, metaTop + 42);
    const todayDate = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    doc.font('Helvetica').text(`${todayDate}`, rightX + 45, metaTop + 42);

    const tableTop = 188;
    doc.rect(20, tableTop, doc.page.width - 40, 18).fill('#F1F5F9');
    doc.fillColor('#0F172A').fontSize(8.5).font('Helvetica-Bold');
    doc.text('Head', 28, tableTop + 4);
    doc.text('Demand', 280, tableTop + 4);
    doc.text('Received', 350, tableTop + 4);
    doc.text('Status', doc.page.width - 90, tableTop + 4);
    doc.moveTo(20, tableTop + 18).lineTo(doc.page.width - 20, tableTop + 18).stroke('#CBD5E1');

    let rowY = tableTop + 24;
    const rows = Array.isArray(data.breakdown) ? data.breakdown : [];
    if (rows.length > 0) {
        doc.fontSize(8).font('Helvetica');
        rows.forEach(row => {
            doc.fillColor('#334155').text(String(row.label || ''), 28, rowY, { width: 240 });
            doc.text(`Rs.${row.demand || 0}`, 280, rowY);
            doc.fillColor('#15803D').text(`Rs.${row.received || 0}`, 350, rowY);
            doc.fillColor(row.status === 'DUE' ? '#B91C1C' : '#15803D').text(String(row.status || ''), doc.page.width - 90, rowY);
            rowY += 16;
        });
    } else {
        doc.fillColor('#334155').fontSize(8.5).font('Helvetica');
        const cleanDetails = (data.details || '').replace(/<br>/g, '\n') || 'School Tuition / Fee Payment';
        doc.text(cleanDetails, 28, rowY, { width: doc.page.width - 60 });
        rowY += 40;
    }

    const totalBoxY = Math.max(rowY + 10, doc.page.height - 110);
    doc.rect(20, totalBoxY, doc.page.width - 40, 26).fill(headerColor);
    doc.fillColor('#FFFFFF').fontSize(10).font('Helvetica-Bold');
    doc.text(opts.totalLabel || 'TOTAL AMOUNT:', 28, totalBoxY + 8);
    doc.text(`Rs. ${opts.totalAmount || 0}/-`, doc.page.width - 130, totalBoxY + 8, { align: 'right' });

    const footerY = doc.page.height - 70;
    doc.fillColor('#64748B').fontSize(7).font('Helvetica-Oblique');
    doc.text(opts.footerNote || 'This is an officially generated digital fee statement from J.R.D. Public School Administration.', 20, footerY, { align: 'center' });

    doc.rect(doc.page.width - 115, footerY - 5, 95, 30).lineWidth(0.5).stroke('#CBD5E1');
    doc.fillColor('#0F172A').fontSize(6.5).font('Helvetica-Bold');
    doc.text('OFFICIAL SEAL & STAMP', doc.page.width - 115, footerY + 8, { width: 95, align: 'center' });
}

async function sendFeePdfReceipt(jid, data) {
    return new Promise((resolve) => {
        try {
            const doc = new PDFDocument({ size: 'A4', margin: 30 });
            let buffers = [];

            doc.on('data', buffers.push.bind(buffers));
            doc.on('end', async () => {
                try {
                    const pdfBuffer = Buffer.concat(buffers);
                    if (sock && isBotReady) {
                        const stuNm = data.name || data.studentName || 'Student';
                        const safeStuName = safePdfText(stuNm, 'Student')
                            .replace(/\s+/g, '_')
                            .replace(/[^A-Za-z0-9_-]/g, '') || 'Student';
                        const ridSafe = safePdfText(data.rid, 'RECEIPT')
                            .replace(/[^A-Za-z0-9_-]/g, '') || 'RECEIPT';
                        const pdfFileName = `Fee_Receipt_${safeStuName}_${ridSafe}.pdf`;
                        const paidAmt = Number(data.paid || data.amount || 0).toLocaleString('en-IN');

                        const captionText =
                            `💰 *कुल जमा राशि:* *₹${paidAmt}/-*\n` +
                            `🧾 *रसीद संख्या:* \`${ridSafe}\``;

                        const sent = await sock.sendMessage(jid, {
                            document: pdfBuffer,
                            mimetype: 'application/pdf',
                            fileName: pdfFileName,
                            caption: captionText
                        });
                        if (sent?.key?.id) {
                            messageCache.set(sent.key.id, {
                                documentMessage: { caption: captionText, fileName: pdfFileName }
                            });
                        }
                    }
                    resolve();
                } catch (e) {
                    console.error('PDF Send Error:', e.message);
                    resolve();
                }
            });

            const mainColor = '#1A365D';
            const leftX = 35;
            const boxW = doc.page.width - 70;

            // Watermark
            doc.save();
            doc.rotate(-30, { origin: [doc.page.width / 2, doc.page.height / 2] });
            doc.fillColor(mainColor).fillOpacity(0.03).fontSize(38).font('Helvetica-Bold');
            doc.text('J.R.D. PUBLIC SCHOOL', doc.page.width / 2 - 220, doc.page.height / 2 - 20, { align: 'center' });
            doc.restore();

            // Double Official Border
            doc.rect(15, 15, doc.page.width - 30, doc.page.height - 30).lineWidth(2).strokeColor(mainColor).stroke();
            doc.rect(19, 19, doc.page.width - 38, doc.page.height - 38).lineWidth(0.5).strokeColor(mainColor).stroke();

            // Header Banner
            doc.rect(25, 25, doc.page.width - 50, 65).fillColor(mainColor).fill();
            doc.fillColor('#FFFFFF').fontSize(22).font('Helvetica-Bold').text('J.R.D. PUBLIC SCHOOL', 25, 34, { align: 'center' });
            doc.fontSize(8.5).font('Helvetica').text('Gram & Post - Marui, Cholapur, Varanasi (U.P.) - 221208', 25, 59, { align: 'center' });
            doc.fontSize(8).font('Helvetica-Bold').text('UDISE: 09670804504 | AFFILIATED TO BASIC SHIKSHA PARISHAD U.P.', 25, 71, { align: 'center' });

            // Title Band
            doc.rect(25, 100, doc.page.width - 50, 24).fillColor('#DCFCE7').fill();
            doc.fillColor('#166534').fontSize(11).font('Helvetica-Bold').text('OFFICIAL FEE PAYMENT RECEIPT (PAID)', 25, 107, { align: 'center' });

            // Student & Receipt Meta Card
            let curY = 136;
            const halfW = boxW / 2;
            const todayDate = data.timestamp || data.date || new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
            doc.rect(leftX, curY, boxW, 56).fillColor('#F8FAFC').fill();
            doc.rect(leftX, curY, boxW, 56).lineWidth(0.7).strokeColor('#CBD5E1').stroke();
            doc.moveTo(leftX + halfW, curY).lineTo(leftX + halfW, curY + 56).lineWidth(0.5).strokeColor('#CBD5E1').stroke();

            const drawMeta = (x, y, k, v, valColor = '#0F172A') => {
                doc.font('Helvetica-Bold').fontSize(8.2).fillColor('#475569').text(k, x, y, { width: 74 });
                doc.font('Helvetica-Bold').fontSize(8.5).fillColor(valColor).text(safePdfText(v, 'N/A'), x + 72, y, { width: halfW - 84 });
            };
            drawMeta(leftX + 8, curY + 7,  'Student Name:', data.name || data.studentName || 'STUDENT');
            drawMeta(leftX + 8, curY + 23, 'Class / Sec:',  data.className || data.class || 'N/A');
            drawMeta(leftX + 8, curY + 39, 'Enrolment No.:', data.enroll || data.scholarNo || 'N/A');
            drawMeta(leftX + halfW + 8, curY + 7,  'Receipt No.:', data.rid || 'N/A', mainColor);
            drawMeta(leftX + halfW + 8, curY + 23, 'Session:',     data.session || '2026-27');
            drawMeta(leftX + halfW + 8, curY + 39, 'Payment Date:', todayDate, '#15803D');
            curY += 68;

            // Fee Breakdown Table Header
            doc.rect(leftX, curY, boxW, 20).fillColor(mainColor).fill();
            doc.font('Helvetica-Bold').fontSize(9).fillColor('#FFFFFF').text('S.No.   Fee Head / Description', leftX + 8, curY + 5, { width: boxW - 120 });
            doc.text('Amount Paid (INR)', leftX + boxW - 115, curY + 5, { width: 107, align: 'right' });
            curY += 20;

            const rows = Array.isArray(data.breakdown) ? data.breakdown : [];
            const totalPaidAmt = Number(data.paid || data.amount || 0);

            if (rows.length > 0) {
                rows.forEach((row, idx) => {
                    const amt = Number(row.received || row.amount || 0);
                    const lbl = safePdfText(row.label || row.name || 'Tuition / School Fee', 'School Fee');
                    if (idx % 2 === 1) doc.rect(leftX, curY, boxW, 18).fillColor('#F8FAFC').fill();
                    doc.rect(leftX, curY, boxW, 18).lineWidth(0.4).strokeColor('#E2E8F0').stroke();
                    doc.font('Helvetica').fontSize(8.8).fillColor('#1E293B').text(`${idx + 1}.    ${lbl}`, leftX + 8, curY + 4, { width: boxW - 125 });
                    doc.font('Helvetica-Bold').fontSize(8.8).fillColor('#15803D').text(`Rs. ${amt.toLocaleString('en-IN')}/-`, leftX + boxW - 115, curY + 4, { width: 107, align: 'right' });
                    curY += 18;
                });
            } else {
                const cleanDet = safePdfText(String(data.details || '').replace(/<br\s*\/?>/gi, ' | '), 'School Fee Payment');
                doc.rect(leftX, curY, boxW, 22).lineWidth(0.4).strokeColor('#E2E8F0').stroke();
                doc.font('Helvetica').fontSize(8.8).fillColor('#1E293B').text(`1.    ${cleanDet}`, leftX + 8, curY + 6, { width: boxW - 125 });
                doc.font('Helvetica-Bold').fontSize(8.8).fillColor('#15803D').text(`Rs. ${totalPaidAmt.toLocaleString('en-IN')}/-`, leftX + boxW - 115, curY + 6, { width: 107, align: 'right' });
                curY += 22;
            }

            // Total Received Bar
            doc.rect(leftX, curY, boxW, 24).fillColor('#DCFCE7').fill();
            doc.rect(leftX, curY, boxW, 24).lineWidth(0.8).strokeColor('#86EFAC').stroke();
            doc.font('Helvetica-Bold').fontSize(10).fillColor('#166534').text('TOTAL AMOUNT RECEIVED (PAID)', leftX + 8, curY + 7, { width: boxW - 130 });
            doc.font('Helvetica-Bold').fontSize(11).fillColor('#15803D').text(`Rs. ${totalPaidAmt.toLocaleString('en-IN')}/-`, leftX + boxW - 120, curY + 6, { width: 112, align: 'right' });
            curY += 36;

            // Official Note
            doc.rect(leftX, curY, boxW, 28).fillColor('#F8FAFC').fill();
            doc.rect(leftX, curY, boxW, 28).lineWidth(0.5).strokeColor('#CBD5E1').stroke();
            doc.font('Helvetica-Oblique').fontSize(8.2).fillColor('#334155').text(
                'Note: Thank you for your timely fee payment. This is a computer-generated official receipt from J.R.D. Public School Accounts Office.',
                leftX + 8, curY + 8, { width: boxW - 16 }
            );

            // Footer Signature & Seal
            const sigY = doc.page.height - 75;
            doc.fillColor('#0F172A').fontSize(9).font('Helvetica-Bold');
            doc.text('Accounts Officer / Cashier', 35, sigY);
            doc.text('Principal / Official Seal', doc.page.width - 160, sigY, { align: 'right' });
            doc.fontSize(7.5).font('Helvetica-Oblique').fillColor('#64748B').text('J.R.D. Public School Administration - Verified Digital Receipt', 25, doc.page.height - 35, { align: 'center' });

            doc.end();
        } catch (err) {
            console.error('PDF Receipt Build Error:', err.message);
            resolve();
        }
    });
}

async function sendFeeReminderPdf(jid, data) {
    return new Promise((resolve) => {
        try {
            const doc = new PDFDocument({ size: 'A5', margin: 20 });
            let buffers = [];

            doc.on('data', buffers.push.bind(buffers));
            doc.on('end', async () => {
                try {
                    const pdfBuffer = Buffer.concat(buffers);
                    if (sock && isBotReady) {
                        const captionText = `🏫 *J.R.D. PUBLIC SCHOOL*\n📄 छात्र *${data.studentName || data.name || ''}* का आधिकारिक बहीखाता विवरण PDF।`;
                        await sock.sendMessage(jid, {
                            document: pdfBuffer,
                            mimetype: 'application/pdf',
                            fileName: `Fee_Notice_${safePdfText(data.studentName || data.name, 'Notice')}.pdf`,
                            caption: captionText
                        });
                    }
                    resolve();
                } catch (e) {
                    console.error('PDF Reminder Send Error:', e.message);
                    resolve();
                }
            });

            buildBrandedFeePdfDoc(doc, data, {
                headerColor: '#B91C1C',
                bandLabel: data.type === 'FEE_STRUCTURE_COMBO' ? 'FULL SESSION FEE STRUCTURE' : 'OFFICIAL FEE REMINDER NOTICE',
                statusLabel: 'DUE',
                totalLabel: 'TOTAL OUTSTANDING DUES:',
                totalAmount: data.totalAmount || 0,
                footerNote: 'Principal / Accounts Administration -- J.R.D. Public School'
            });

            doc.end();
        } catch (err) {
            console.error('PDF Reminder Build Error:', err.message);
            resolve();
        }
    });
}
// 📄 OFFICIAL A4 JRD NOTICE PDF BUILDER (Letterhead Engine)
// 📄 OFFICIAL A4 JRD NOTICE PDF BUILDER (Letterhead Engine - Upgraded Safe Version)
function buildOfficialNoticePdfBuffer(title, message, recipientName, dateStr) {
    return new Promise((resolve) => {
        try {
            const doc = new PDFDocument({ size: 'A4', margin: 30 });
            let buffers = [];

            doc.on('data', buffers.push.bind(buffers));
            doc.on('end', () => resolve(Buffer.concat(buffers)));

            const mainColor = '#1A365D'; // Official Navy

            // Watermark (बैकग्राउंड वाटरमार्क)
            doc.save();
            doc.rotate(-30, { origin: [doc.page.width / 2, doc.page.height / 2] });
            doc.fillColor(mainColor).fillOpacity(0.03).fontSize(38).font('Helvetica-Bold');
            doc.text('J.R.D. PUBLIC SCHOOL', doc.page.width / 2 - 220, doc.page.height / 2 - 20, { align: 'center' });
            doc.restore();

            // Borders (डबल बॉर्डर)
            doc.rect(15, 15, doc.page.width - 30, doc.page.height - 30).lineWidth(2).strokeColor(mainColor).stroke();
            doc.rect(19, 19, doc.page.width - 38, doc.page.height - 38).lineWidth(0.5).strokeColor(mainColor).stroke();

            // Header Banner
            doc.rect(25, 25, doc.page.width - 50, 65).fillColor(mainColor).fill();
            doc.fillColor('#FFFFFF').fontSize(22).font('Helvetica-Bold').text('J.R.D. PUBLIC SCHOOL', 25, 34, { align: 'center' });
            doc.fontSize(8.5).font('Helvetica').text('Gram & Post - Marui, Cholapur, Varanasi (U.P.) - 221208', 25, 59, { align: 'center' });
            doc.fontSize(8).font('Helvetica-Bold').text('UDISE: 09670804504 | AFFILIATED TO BASIC SHIKSHA PARISHAD U.P.', 25, 71, { align: 'center' });

            // Title Strip (शीर्षक पट्टी)
            doc.rect(25, 100, doc.page.width - 50, 24).fillColor('#F1F5F9').fill();
            const cleanTitle = safePdfText(title, 'OFFICIAL CIRCULAR / NOTICE');
            doc.fillColor(mainColor).fontSize(11).font('Helvetica-Bold').text(cleanTitle, 25, 107, { align: 'center' });

            // Meta Info (दिनांक और प्राप्तकर्ता)
            const cleanRecipient = safePdfText(recipientName, 'All Concerned');
            const cleanDate = dateStr || new Date().toLocaleDateString('en-GB');

            doc.fillColor('#334155').fontSize(9).font('Helvetica-Bold').text(`Date: ${cleanDate}`, 35, 135);
            doc.text(`Recipient: ${cleanRecipient}`, doc.page.width - 200, 135, { align: 'right' });
            doc.moveTo(25, 150).lineTo(doc.page.width - 25, 150).strokeColor('#CBD5E1').stroke();

           // Official Professional Fee Statement & Circular Layout Engine
            const rawMsg = String(message || '')
                .replace(/<br\s*\/?>/gi, '\n')
                .replace(/\r\n/g, '\n')
                .replace(/\*/g, '')
                .replace(/₹/g, 'Rs. ')
                .replace(/[^\x20-\x7E\n]/g, '');

            const leftX = 35;
            const boxW = doc.page.width - 70;
            let curY = 158;

            const ensureSpace = (needed = 26) => {
                if (curY + needed > doc.page.height - 95) {
                    doc.addPage();
                    doc.rect(15, 15, doc.page.width - 30, doc.page.height - 30).lineWidth(2).strokeColor(mainColor).stroke();
                    doc.rect(19, 19, doc.page.width - 38, doc.page.height - 38).lineWidth(0.5).strokeColor(mainColor).stroke();
                    curY = 35;
                }
            };

            const isFeeStatement = /PAID FEE BREAKDOWN/i.test(rawMsg) && /PENDING FEE BREAKDOWN/i.test(rawMsg);

            if (isFeeStatement) {
                const lines = rawMsg.split('\n').map(l => l.trim()).filter(Boolean);
                let stuName = cleanRecipient, stuFather = '-', stuClass = '-', stuEnroll = '-', stuSession = '-';
                let totalReceived = 'Rs. 0', totalDemand = 'Rs. 0', netDue = 'Rs. 0';
                let noteLine = 'Parents/Guardians are requested to clear the pending dues at the earliest.';
                const paidItems = [];
                const dueItems = [];
                let mode = 'META';

                for (const line of lines) {
                    if (/^1\.\s*PAID/i.test(line)) { mode = 'PAID'; continue; }
                    if (/^2\.\s*PENDING/i.test(line)) { mode = 'PENDING'; continue; }
                    if (/^Note:/i.test(line)) { noteLine = line.replace(/^Note:\s*/i, '').trim(); mode = 'DONE'; continue; }

                    if (mode === 'META') {
                        const mName = line.match(/Name:\s*([^|]+)/i);
                        const mFath = line.match(/Father:\s*([^|]+)/i);
                        const mCls  = line.match(/Class:\s*([^|]+)/i);
                        const mEnr  = line.match(/Enrolment:\s*([^|]+)/i);
                        const mSes  = line.match(/Session:\s*(.+)$/i);
                        if (mName) stuName = mName[1].trim();
                        if (mFath) stuFather = mFath[1].trim();
                        if (mCls)  stuClass = mCls[1].trim();
                        if (mEnr)  stuEnroll = mEnr[1].trim();
                        if (mSes)  stuSession = mSes[1].trim();
                    } else if (mode === 'PAID') {
                        const mTot = line.match(/^Total Received:\s*(.+)$/i);
                        if (mTot) { totalReceived = mTot[1].trim(); continue; }
                        const kv = line.match(/^-?\s*([^:]+):\s*(.+)$/);
                        if (kv) paidItems.push({ label: kv[1].trim(), amt: kv[2].trim() });
                    } else if (mode === 'PENDING') {
                        const mDem = line.match(/Total Demand:\s*([^|]+)/i);
                        const mNet = line.match(/Net Pending Due:\s*(.+)$/i);
                        if (mDem || mNet) {
                            if (mDem) totalDemand = mDem[1].trim();
                            if (mNet) netDue = mNet[1].trim();
                            continue;
                        }
                        const kv = line.match(/^-?\s*([^:]+):\s*(.+)$/);
                        if (kv) dueItems.push({ label: kv[1].trim(), amt: kv[2].trim() });
                    }
                }

                // 1. Official Student Details Card
                const halfW = boxW / 2;
                doc.rect(leftX, curY, boxW, 56).fillColor('#F8FAFC').fill();
                doc.rect(leftX, curY, boxW, 56).lineWidth(0.7).strokeColor('#CBD5E1').stroke();
                doc.moveTo(leftX + halfW, curY).lineTo(leftX + halfW, curY + 56).lineWidth(0.5).strokeColor('#CBD5E1').stroke();

                const drawMeta = (x, y, k, v) => {
                    doc.font('Helvetica-Bold').fontSize(8.2).fillColor('#475569').text(k, x, y, { width: 72 });
                    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0F172A').text(v, x + 70, y, { width: halfW - 82 });
                };
                drawMeta(leftX + 8, curY + 7,  'Student Name:', stuName);
                drawMeta(leftX + 8, curY + 23, 'Class / Sec:',  stuClass);
                drawMeta(leftX + 8, curY + 39, 'Session:',      stuSession);
                drawMeta(leftX + halfW + 8, curY + 7,  "Father's Name:", stuFather);
                drawMeta(leftX + halfW + 8, curY + 23, 'Enrolment No.:', stuEnroll);
                drawMeta(leftX + halfW + 8, curY + 39, 'Statement Date:', cleanDate);
                curY += 66;

                // Helper: Render Professional 2-Column Ledger Table
                const drawLedgerTable = (heading, items, headBg, amtColor, totalLabel, totalVal, totalBg) => {
                    ensureSpace(50);
                    doc.rect(leftX, curY, boxW, 20).fillColor(headBg).fill();
                    doc.font('Helvetica-Bold').fontSize(9).fillColor('#FFFFFF').text(heading, leftX + 8, curY + 5, { width: boxW - 110 });
                    doc.text('Amount (INR)', leftX + boxW - 105, curY + 5, { width: 97, align: 'right' });
                    curY += 20;

                    if (items.length === 0) {
                        ensureSpace(18);
                        doc.rect(leftX, curY, boxW, 18).lineWidth(0.5).strokeColor('#CBD5E1').stroke();
                        doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#64748B').text('Nil / No entries', leftX + 8, curY + 5);
                        curY += 18;
                    } else {
                        items.forEach((it, idx) => {
                            ensureSpace(18);
                            if (idx % 2 === 1) doc.rect(leftX, curY, boxW, 17).fillColor('#F8FAFC').fill();
                            doc.rect(leftX, curY, boxW, 17).lineWidth(0.4).strokeColor('#E2E8F0').stroke();
                            doc.font('Helvetica').fontSize(8.5).fillColor('#1E293B').text(`${idx + 1}.  ${it.label}`, leftX + 8, curY + 4, { width: boxW - 125 });
                            doc.font('Helvetica-Bold').fontSize(8.5).fillColor(amtColor).text(it.amt, leftX + boxW - 115, curY + 4, { width: 107, align: 'right' });
                            curY += 17;
                        });
                    }

                    ensureSpace(22);
                    doc.rect(leftX, curY, boxW, 20).fillColor(totalBg).fill();
                    doc.rect(leftX, curY, boxW, 20).lineWidth(0.7).strokeColor('#CBD5E1').stroke();
                    doc.font('Helvetica-Bold').fontSize(9).fillColor('#0F172A').text(totalLabel, leftX + 8, curY + 5, { width: boxW - 130 });
                    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(amtColor).text(totalVal, leftX + boxW - 120, curY + 5, { width: 112, align: 'right' });
                    curY += 28;
                };

                // 2. Paid & Pending Tables
                drawLedgerTable('1. FEE RECEIVED BREAKDOWN (PAID)', paidItems, '#166534', '#15803D', 'TOTAL FEE RECEIVED', totalReceived, '#DCFCE7');
                drawLedgerTable('2. PENDING FEE BREAKDOWN (DUE)', dueItems, '#991B1B', '#B91C1C', 'NET PENDING BALANCE', netDue, '#FEE2E2');

                // 3. 3-Column Financial Summary Strip
                ensureSpace(46);
                const col3 = boxW / 3;
                const drawSumBox = (x, label, val, bg, fg) => {
                    doc.rect(x, curY, col3 - 4, 38).fillColor(bg).fill();
                    doc.rect(x, curY, col3 - 4, 38).lineWidth(0.7).strokeColor('#CBD5E1').stroke();
                    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#475569').text(label, x + 4, curY + 6, { width: col3 - 12, align: 'center' });
                    doc.font('Helvetica-Bold').fontSize(11).fillColor(fg).text(val, x + 4, curY + 19, { width: col3 - 12, align: 'center' });
                };
                drawSumBox(leftX,            'TOTAL PERIOD DEMAND', totalDemand,   '#F1F5F9', '#0F172A');
                drawSumBox(leftX + col3 + 2, 'TOTAL RECEIVED',      totalReceived, '#F0FDF4', '#15803D');
                drawSumBox(leftX + col3 * 2 + 4, 'NET PAYABLE DUE', netDue,        '#FEF2F2', '#B91C1C');
                curY += 46;

                // 4. Official Note Box
                ensureSpace(34);
                doc.rect(leftX, curY, boxW, 28).fillColor('#F8FAFC').fill();
                doc.rect(leftX, curY, boxW, 28).lineWidth(0.5).strokeColor('#CBD5E1').stroke();
                doc.font('Helvetica-Oblique').fontSize(8.2).fillColor('#334155').text(`Note: ${noteLine}`, leftX + 8, curY + 8, { width: boxW - 16, align: 'left' });
            } else {
                // Fallback for Regular Official Circulars / Notices
                for (const rawLine of rawMsg.split('\n')) {
                    const line = rawLine.trim();
                    if (!line) { curY += 6; continue; }
                    ensureSpace(18);
                    doc.font('Helvetica').fontSize(9.5).fillColor('#0F172A').text(line, leftX + 2, curY, { width: boxW - 4, lineGap: 4 });
                    curY = doc.y + 4;
                }
            }

            // Footer Signature (हस्ताक्षर एवं मुहर)
            const sigY = doc.page.height - 75;
            doc.fillColor('#0F172A').fontSize(9).font('Helvetica-Bold');
            doc.text('Authorized Signatory', 35, sigY);
            doc.text('Principal / Official Seal', doc.page.width - 160, sigY, { align: 'right' });
            doc.fontSize(7.5).font('Helvetica-Oblique').fillColor('#64748B').text('J.R.D. Public School Administration - System Generated Circular', 25, doc.page.height - 35, { align: 'center' });

            doc.end();
        } catch (e) {
            console.error('❌ PDF Buffer Build Error:', e.message);
            resolve(null);
        }
    });
}

async function generateHindiVoiceNote(text) {
    if (!text || String(text).trim().length === 0) {
        console.log('⚠️ वॉइस जनरेशन निरस्त: टेक्स्ट खाली है।');
        return null;
    }

    // TTS ke liye text saaf karo (emoji / markdown symbols se audio khali aa sakta hai)
    const cleanText = String(text)
        .replace(/[*_~`#>]/g, '')
        .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
        .replace(/[<&]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    if (!cleanText) return null;

    const stamp = Date.now() + '_' + Math.floor(Math.random() * 1000000);
    const mp3Path = path.join(os.tmpdir(), `swara_raw_${stamp}.mp3`);
    const oggPath = path.join(os.tmpdir(), `swara_final_${stamp}.ogg`);

    const cleanup = () => {
        try { if (fs.existsSync(mp3Path)) fs.unlinkSync(mp3Path); } catch (e) {}
        try { if (fs.existsSync(oggPath)) fs.unlinkSync(oggPath); } catch (e) {}
    };

    try {
        let mp3Buffer = null;
        const maxAttempts = 3;

        for (let attempt = 1; attempt <= maxAttempts && !mp3Buffer; attempt++) {
            try {
                const tts = new MsEdgeTTS();
                await tts.setMetadata(HINDI_FEMALE_VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);

                const res = await tts.toStream(cleanText);
                // v2 => { audioStream }, v1 => seedha stream
                const stream = (res && res.audioStream) ? res.audioStream : res;

                const chunks = [];
                await new Promise((resolve, reject) => {
                    const timer = setTimeout(() => reject(new Error('TTS stream timeout (25s)')), 25000);
                    stream.on('data', (c) => chunks.push(Buffer.from(c)));
                    stream.on('end', () => { clearTimeout(timer); resolve(); });
                    stream.on('close', () => { clearTimeout(timer); resolve(); });
                    stream.on('error', (e) => { clearTimeout(timer); reject(e); });
                });

                const buf = Buffer.concat(chunks);
                if (buf.length > 1000) {
                    mp3Buffer = buf;
                } else {
                    throw new Error(`Audio bahut chhota aaya (${buf.length} bytes)`);
                }
            } catch (connErr) {
                console.error(`⚠️ Edge-TTS प्रयास ${attempt} विफल:`, connErr.message);
                if (attempt < maxAttempts) await new Promise(r => setTimeout(r, 1500));
            }
        }

        if (!mp3Buffer) {
            console.error('❌ Edge-TTS से ऑडियो नहीं मिला (msedge-tts@latest install करें)।');
            cleanup();
            return null;
        }

        fs.writeFileSync(mp3Path, mp3Buffer);
        console.log(`🎙️ MP3 तैयार: ${mp3Buffer.length} bytes`);

        return await new Promise((resolveFinal) => {
            ffmpeg(mp3Path)
                .noVideo()
                .audioCodec('libopus')
                .audioChannels(1)
                .audioFrequency(48000)
                .audioBitrate('32k')
                .format('ogg')
                .addOutputOptions(['-application voip'])
                .on('end', () => {
                    try {
                        const finalBuffer = fs.readFileSync(oggPath);
                        console.log(`✅ OGG तैयार: ${finalBuffer.length} bytes`);
                        cleanup();
                        resolveFinal(finalBuffer);
                    } catch (readErr) {
                        console.error('❌ OGG पढ़ने में विफलता:', readErr.message);
                        cleanup();
                        resolveFinal(null);
                    }
                })
                .on('error', (ffmpegErr) => {
                    console.error('❌ FFmpeg Opus एन्कोडिंग विफल:', ffmpegErr.message);
                    cleanup();
                    resolveFinal(null);
                })
                .save(oggPath);
        });

    } catch (finalCatchErr) {
        console.error('❌ generateHindiVoiceNote अपवाद:', finalCatchErr.message);
        cleanup();
        return null;
    }
}

// 🛡️ सुरक्षित और क्रैश-प्रूफ ऑटो-मैसेज प्रोसेसिंग क्यू (डिस्क बैकअप + रीट्राई)
const QUEUE_FILE = path.join(__dirname, 'pending_queue.json');
let messageQueue = [];
let failedAlertsLog = [];
let isProcessingQueue = false;

function saveQueueToDisk() {
    try { fs.writeFileSync(QUEUE_FILE, JSON.stringify(messageQueue)); } catch (e) {}
}

function loadQueueFromDisk() {
    try {
        if (fs.existsSync(QUEUE_FILE)) {
            const saved = JSON.parse(fs.readFileSync(QUEUE_FILE, 'utf8'));
            if (Array.isArray(saved) && saved.length > 0) {
                messageQueue = saved;
                console.log(`♻️ रीस्टार्ट के बाद ${messageQueue.length} पेंडिंग संदेश रिकवर हुए!`);
            }
        }
    } catch (e) {}
}
loadQueueFromDisk();

// ⚙️ Environment Variables से बदलने योग्य सेटिंग (सेकंड में)
const envNum = (key, def, min) => {
    const n = Number(process.env[key]);
    return Number.isFinite(n) && n >= min ? n : def;
};
const QUEUE_CFG = {
    gapMin: envNum('GAP_MIN_SEC', 35, 20), gapMax: envNum('GAP_MAX_SEC', 60, 20),
    feeMin: envNum('FEE_GAP_MIN_SEC', 45, 30), feeMax: envNum('FEE_GAP_MAX_SEC', 60, 30),
    batchSize: envNum('BATCH_SIZE', 12, 1),
    pauseMin: envNum('BATCH_PAUSE_MIN_SEC', 120, 60), pauseMax: envNum('BATCH_PAUSE_MAX_SEC', 180, 60)
};
const BROADCAST_DIR = path.join(__dirname, 'broadcast_files');
const randSec = (a, b) => Math.round((a + Math.random() * Math.max(0, b - a)) * 1000);
let sentInBatch = 0;

async function processQueue() {
    if (isProcessingQueue || messageQueue.length === 0) return;
    isProcessingQueue = true;

    while (messageQueue.length > 0) {
     if (!sock || !isBotReady) {
            console.log('⏳ बॉट रीकनेक्ट हो रहा है, 5 सेकंड बाद पुनः प्रयास...');
            await new Promise(res => setTimeout(res, 5000));
            continue;
        }       
        const item = messageQueue[0];
        let sendFailed = false;
        let skipRetry = false;
        let failReason = '';
        try {
            const formattedNumber = normalizeIndianPhone(item.number);
            if (!formattedNumber) {
                skipRetry = true;
                failReason = 'अमान्य मोबाइल नंबर';
                throw new Error(failReason);
            }
            let jid = formattedNumber + '@s.whatsapp.net';

            if (sock && (isBotReady || sock.user)) {
                // ✅ भेजने से पहले वेरिफाई करें कि नंबर पर WhatsApp अकाउंट है या नहीं
                try {
                    const waCheck = await sock.onWhatsApp(jid);
                    if (Array.isArray(waCheck) && waCheck.length > 0) {
                        if (!waCheck[0].exists) {
                            skipRetry = true;
                            failReason = 'WhatsApp अकाउंट नहीं है';
                            throw new Error(failReason);
                        }
                        if (waCheck[0].jid) jid = waCheck[0].jid;
                    }
                } catch (chkErr) {
                    if (skipRetry) throw chkErr;
                }

                if (item.type === 'BROADCAST_FILE') {
                    if (!fs.existsSync(item.filePath)) {
                        skipRetry = true;
                        failReason = 'PDF फ़ाइल नहीं मिली';
                        throw new Error(failReason);
                    }
                    await sock.sendMessage(jid, {
                        document: fs.readFileSync(item.filePath),
                        mimetype: 'application/pdf',
                        fileName: item.fileName,
                        caption: String(item.caption).split('{name}').join(item.name || 'अभिभावक')
                    });
                }
                else if (item.type === 'FEE_REMINDER_COMBO' || item.type === 'FEE_STRUCTURE_COMBO') {
                    let voiceScript = item.voiceText || "";
                    if (item.type === 'FEE_REMINDER_COMBO') {
                        const dueBlockMatch = String(item.message || "").match(/\*बकाया विवरण:\*\s*([\s\S]*?)\n━/);
                        const reminderDueText = dueBlockMatch ? dueBlockMatch[1] : "";
                        voiceScript = buildFeeDueVoiceScript_({
                            studentName: item.studentName || item.name || '',
                            className: item.className || '',
                            grandDue: item.totalAmount || 0,
                            dueText: reminderDueText
                        });
                    } else if (!voiceScript.trim()) {
                        voiceScript = `नमस्कार! प्रिय अभिभावक, जे आर डी पब्लिक स्कूल मरुई से विनम्र निवेदन है। आपके बच्चे ${item.studentName || ''} की फीस ${item.totalAmount || 0} रुपये है। धन्यवाद!`;
                    }
                    // 1️⃣ हिंदी वॉइस नोट (Recording इंडिकेटर के साथ)
                    try { await sock.sendPresenceUpdate('recording', jid); } catch (e) {}
                    const audioBuffer = await generateHindiVoiceNote(voiceScript);
                    try { await sock.sendPresenceUpdate('paused', jid); } catch (e) {}

                    if (audioBuffer) {
                        await sock.sendMessage(jid, { audio: audioBuffer, mimetype: 'audio/ogg; codecs=opus', ptt: true });
                        // ⏱️ उसी बच्चे के अगले मैसेज से पहले कुल 5 सेकंड का गैप (3s रुककर + 2s typing)
                        await new Promise(res => setTimeout(res, 3000));
                        try { await sock.sendPresenceUpdate('composing', jid); } catch (e) {}
                        await new Promise(res => setTimeout(res, 2000));
                        try { await sock.sendPresenceUpdate('paused', jid); } catch (e) {}
                    }

                  // 2️⃣ QR इमेज के कैप्शन में पूरा हिसाब व /pay लिंक (फेल-सेफ सुरक्षा के साथ)
                    if (item.type === 'FEE_REMINDER_COMBO' && item.qrUrl) {
                        const cap = item.message || '';
                        try {
                            if (cap.length <= 1000) {
                                await sock.sendMessage(jid, { image: { url: item.qrUrl }, caption: cap });
                            } else {
                                await sock.sendMessage(jid, { text: cap });
                                await new Promise(res => setTimeout(res, 5000));
                                await sock.sendMessage(jid, { image: { url: item.qrUrl }, caption: '📲 फीस जमा करने हेतु QR स्कैन करें' });
                            }
                        } catch (qrErr) {
                            console.error('⚠️ QR इमेज फेल, टेक्स्ट रिमाइंडर भेजा जा रहा है:', qrErr.message);
                            if (cap) await sock.sendMessage(jid, { text: cap });
                        }
                    } else {
                        if (item.message) await sock.sendMessage(jid, { text: item.message });
                        await new Promise(res => setTimeout(res, 5000));
                        await sendFeeReminderPdf(jid, item);
                    }
                }

                // 🎯 B. NEW ADMISSION & CLASS PROMOTION CONFIRMATION
                else if (item.type === 'ADMISSION_CONFIRMATION' || item.type === 'PROMOTION_CONFIRMATION' || item.type === 'ADMISSION' || item.action === 'ADMISSION_NOTIFICATION' || item.action === 'addNewAdmission') {
                    const isPromo = item.type === 'PROMOTION_CONFIRMATION' || item.action === 'PROMOTION_CONFIRMATION';
                   const feeStruct = item.feeStructure || {};

                    let mSingle = parseFloat(feeStruct.monthly_fee || item.monthlyFee || 0);
                    let mTotal = parseFloat(feeStruct.monthly_total || (mSingle * 12) || 0);
                    let admFee = parseFloat(feeStruct.admission_fee || item.admission_fee || 0);
                    let regFee = parseFloat(feeStruct.registration_fee || item.registration_fee || 0);
                    let chgFee = parseFloat(feeStruct.class_change_fee || item.class_change_fee || 0);
                    let halfFee = parseFloat(feeStruct.half_yearly_exam_fee || item.half_yearly_exam_fee || 0);
                    let annuFee = parseFloat(feeStruct.annual_exam_fee || item.annual_exam_fee || 0);
                    let pracFee = parseFloat(feeStruct.practical_fee || item.practical_fee || 0);
                    let boardFee = parseFloat(feeStruct.board_fee || item.board_fee || 0);
                    let admitFee = parseFloat(feeStruct.admit_card_fee || item.admit_card_fee || 0);

                    let grandTotal = item.totalAmount || feeStruct.grand_total || feeStruct.total_amount || (mTotal + admFee + regFee + chgFee + halfFee + annuFee + pracFee + boardFee + admitFee);

                    let voiceFeeList = [];
                    if (mTotal > 0) voiceFeeList.push(`वार्षिक शिक्षण शुल्क ${mTotal} रुपये`);
                    if (admFee > 0) voiceFeeList.push(`प्रवेश शुल्क ${admFee} रुपये`);
                    if (regFee > 0) voiceFeeList.push(`पंजीकरण शुल्क ${regFee} रुपये`);
                    if (chgFee > 0) voiceFeeList.push(`कक्षा परिवर्तन शुल्क ${chgFee} रुपये`);
                    if (halfFee > 0) voiceFeeList.push(`छमाही परीक्षा शुल्क ${halfFee} रुपये`);
                    if (annuFee > 0) voiceFeeList.push(`वार्षिक परीक्षा शुल्क ${annuFee} रुपये`);
                    if (pracFee > 0) voiceFeeList.push(`प्रैक्टिकल फीस ${pracFee} रुपये`);
                    if (boardFee > 0) voiceFeeList.push(`बोर्ड परीक्षा शुल्क ${boardFee} रुपये`);
                    if (admitFee > 0) voiceFeeList.push(`एडमिट कार्ड शुल्क ${admitFee} रुपये`);

                    const feeDescText = voiceFeeList.length > 0 ? voiceFeeList.join(', ') : 'कोई अतिरिक्त शुल्क देय नहीं';
                    const sName = item.studentName || item.name || 'छात्र';
                    const cName = item.className || item.class || '-';

                    let voiceScript = isPromo
                        ? `नमस्कार! जे आर डी पब्लिक स्कूल मरुई में आपका हार्दिक स्वागत है। बधाई हो, आपके प्रिय बच्चे ${sName} को अगली कक्षा ${cName} में प्रमोट कर दिया गया है। नई कक्षा के लिए स्वीकृत फ़ीस का विवरण इस प्रकार है: ${feeDescText}। पूरे शैक्षणिक सत्र में कुल मिलाकर ${grandTotal} रुपये का शुल्क देय होगा। नये सत्र की हार्दिक शुभकामनाएँ!`
                        : `नमस्कार! जे आर डी PUBLIC SCHOOL मरुई परिवार में आपका हार्दिक स्वागत है। आपके प्रिय बच्चे ${sName} का कक्षा ${cName} में नया दाखिला सफलतापूर्वक पूर्ण हो चुका है। स्वीकृत फ़ीस का विवरण इस प्रकार है: ${feeDescText}। पूरे शैक्षणिक सत्र में कुल मिलाकर ${grandTotal} रुपये का शुल्क देय होगा। नये सत्र की ढेरों शुभकामनाएँ!`;

                    const audioBuffer = await generateHindiVoiceNote(voiceScript);
                    if (audioBuffer) {
                        await sock.sendMessage(jid, { audio: audioBuffer, mimetype: 'audio/ogg; codecs=opus', ptt: true });
                    }

                    if (item.message && item.message.trim().length > 0) {
                        await sock.sendMessage(jid, { text: item.message });
                        await new Promise(res => setTimeout(res, 1500));
                    }

                    await sendAdmissionOrPromotionPdf(jid, item);
                }
// 🎯 C. FEE PAYMENT RECEIPT
                else if (item.type === 'FEE_RECEIPT' || item.type === 'PAYMENT' || (parseFloat(item.paid) > 0 && item.rid)) {
                    const cleanDet = (item.details || '').replace(/<br\s*\/?>/gi, "\n");
                    const studentNameClean = String(item.name || item.studentName || 'विद्यार्थी')
                        .replace(/[\r\n]+/g, ' ')
                        .replace(/\s+/g, ' ')
                        .trim();
                    const paidAmount = Number(item.paid || item.amount || 0);
                    const paidFormatted = paidAmount.toLocaleString('en-IN');

                    const breakdownList = Array.isArray(item.breakdown) ? item.breakdown : [];
                    const voiceFeeList = [];
                    const textItems = [];

                    if (breakdownList.length > 0) {
                        breakdownList.forEach(b => {
                            const amt = parseFloat(b.received || b.amount || 0);
                            if (amt > 0) {
                                const labelName = b.label || 'शुल्क';
                                voiceFeeList.push(`${labelName} ${amt} रुपये`);
                                textItems.push(`• *${labelName}:* ₹${amt.toLocaleString('en-IN')}/-`);
                            }
                        });
                    }

                    const textBreakdownDetails = textItems.length > 0 ? textItems.join('\n') : (cleanDet || `• *फीस जमा:* ₹${paidFormatted}/-`);
                    const voiceBreakdownText = voiceFeeList.length > 0 ? "जमा की गई मदों का विवरण इस प्रकार है: " + voiceFeeList.join(', ') + "। " : "";

                    // 1️⃣ Standalone Full-Width Official Text Receipt
                   const textToSend =
                        `🏛️ *J.R.D. PUBLIC SCHOOL*\n` +
                        `📍 *मरुई, वाराणसी (उ.प्र.)*\n` +
                        `🧾 *आधिकारिक शुल्क जमा रसीद*\n` +
                        `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                        `👤 *विद्यार्थी का नाम:* *${studentNameClean}*\n` +
                        `🏫 *कक्षा:* ${item.className || item.class || 'N/A'}\n` +
                        `📅 *सत्र:* ${item.session || '2026-27'}\n` +
                        `🆔 *रसीद संख्या:* \`${item.rid || 'N/A'}\`\n` +
                        `💰 *कुल जमा राशि:* *₹${paidFormatted}/-*\n\n` +
                        `📊 *जमा शुल्क का मदवार विवरण:*\n` +
                        `${textBreakdownDetails}\n` +
                        `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                        `_आपकी डिजिटल PDF रसीद नीचे संलग्न है।_\n` +
                        `भवदीय,\n` +
                        `*लेखा कार्यालय — J.R.D. Public School, मरुई*`;

                    await sock.sendMessage(jid, { text: textToSend });
                    await new Promise(res => setTimeout(res, 1200));

                    // 2️⃣ Swara Hindi Voice Note
                    const voiceScript = `नमस्ते! आदरणीय अभिभावक जी, जे.आर.डी. पब्लिक स्कूल मरुई में आपके पाल्य ${studentNameClean} की कुल ${paidAmount} रुपये फीस सफलतापूर्वक जमा कर ली गई है। ${voiceBreakdownText}डिजिटल रसीद नीचे संलग्न है। धन्यवाद!`;
                    const audioBuffer = await generateHindiVoiceNote(voiceScript);
                    if (audioBuffer) {
                        await sock.sendMessage(jid, { audio: audioBuffer, mimetype: 'audio/ogg; codecs=opus', ptt: true });
                    }

                    // 3️⃣ Official A4 PDF Receipt (2-line caption: Amount + Receipt ID)
                    await new Promise(res => setTimeout(res, 1200));
                    await sendFeePdfReceipt(jid, item);
                }

                // 🎯 D. TEACHER WELCOME (TEXT + SWARA AI VOICE + 100% BRANDED OFFICIAL JOINING LETTER PDF)
                else if (item.type === 'TEACHER_WELCOME' || item.action === 'save_teacher') {
                    // 1. टेक्स्ट मैसेज भेजें
                    if (item.message && item.message.trim().length > 0) {
                        await sock.sendMessage(jid, { text: item.message });
                        await new Promise(res => setTimeout(res, 1200));
                    }

                    // 2. Swara AI वॉइस नोट
                    let audioBuffer = null;
                    if (item.audio_url && item.audio_url.startsWith('http')) {
                        try {
                            const audioRes = await axios.get(item.audio_url, { 
                                responseType: 'arraybuffer', 
                                timeout: 10000,
                                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
                            });
                            audioBuffer = Buffer.from(audioRes.data);
                        } catch (e) {
                            console.error("⚠️ ऑनलाइन ऑडियो डाउनलोड फेल, स्वरा TTS से नया बना रहे हैं...");
                        }
                    }

                    if (!audioBuffer) {
                        const scriptText = `नमस्ते! आदरणीय ${item.name || 'शिक्षक'} जी, जानकी बाल शिक्षा निकेतन परिवार में आपका हार्दिक स्वागत एवं अभिनंदन है। आपकी लॉगिन आईडी, पासवर्ड और आधिकारिक नियुक्ति पत्र संदेश में नीचे भेजा जा रहा है। धन्यवाद!`;
                        audioBuffer = await generateHindiVoiceNote(scriptText);
                    }

                    if (audioBuffer) {
                        await sock.sendMessage(jid, { audio: audioBuffer, mimetype: 'audio/ogg; codecs=opus', ptt: true });
                        await new Promise(res => setTimeout(res, 1500));
                    }

                    // 3. 📄 100% BRANDED HIGH-QUALITY OFFICIAL JOINING LETTER PDF
                    try {
                        let pdfBuffer = null;

                        // यदि PHP URL दिया है तो डाउनलोड करने का प्रयास करें
                        if (item.pdf_url && item.pdf_url.startsWith('http')) {
                            try {
                                const pdfRes = await axios.get(item.pdf_url, { 
                                    responseType: 'arraybuffer', 
                                    timeout: 12000,
                                    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
                                });
                                const downloadedBuf = Buffer.from(pdfRes.data);
                                if (downloadedBuf.toString('utf8', 0, 4) === '%PDF') {
                                    pdfBuffer = downloadedBuf;
                                }
                            } catch (dErr) {
                                console.log("⚠️ PHP URL से PDF डाउनलोड नहीं हो पाया, ऑटो-जनरेटर यूज़ हो रहा है...");
                            }
                        }

                        // यदि PHP से PDF न मिले, तो Node.js खुद Branded A4 Official Joining Letter बनाएगा
                        if (!pdfBuffer) {
                            pdfBuffer = await new Promise((resolve) => {
                                const doc = new PDFDocument({ size: 'A4', margin: 30 });
                                let buffers = [];
                                doc.on('data', buffers.push.bind(buffers));
                                doc.on('end', () => resolve(Buffer.concat(buffers)));

                                const mainColor = '#1A365D'; // डार्क नेवी ब्लू
                                const todayDate = new Date().toLocaleDateString('en-IN', {
                                    timeZone: 'Asia/Kolkata',
                                    day: '2-digit',
                                    month: 'short',
                                    year: 'numeric'
                                });

                                const teacherName = item.name || item.studentName || 'Teacher';
                                const teacherId = item.teacher_id || item.teacherId || item.scholarNo || 'N/A';
                                const teacherPass = item.password || 'jrd123';
                                const teacherClass = item.className || item.class_assigned || item.class || 'Class 10';
                                const teacherSub = item.subject || 'General';
                                const teacherDesig = item.designation || 'Teacher';
                                const teacherPhone = item.number || item.phone || 'N/A';

                                // 🏛️ 1. वाटरमार्क
                                doc.save();
                                doc.rotate(-30, { origin: [doc.page.width / 2, doc.page.height / 2] });
                                doc.fillColor(mainColor).fillOpacity(0.03).fontSize(38).font('Helvetica-Bold');
                                doc.text('J.R.D. PUBLIC SCHOOL', doc.page.width / 2 - 220, doc.page.height / 2 - 20, { align: 'center' });
                                doc.restore();

                                // 🏛️ 2. डबल बॉर्डर
                                doc.rect(15, 15, doc.page.width - 30, doc.page.height - 30).lineWidth(2).strokeColor(mainColor).stroke();
                                doc.rect(19, 19, doc.page.width - 38, doc.page.height - 38).lineWidth(0.5).strokeColor(mainColor).stroke();

                                // 🏛️ 3. स्कूल हेडर
                                doc.rect(25, 25, doc.page.width - 50, 65).fillColor(mainColor).fill();
                                doc.fillColor('#FFFFFF').fontSize(22).font('Helvetica-Bold').text('J.R.D. PUBLIC SCHOOL', 25, 34, { align: 'center' });
                                doc.fontSize(8.5).font('Helvetica').text('Gram & Post - Marui, Cholapur, Varanasi (U.P.) - 221208', 25, 59, { align: 'center' });
                                doc.fontSize(8).font('Helvetica-Bold').text('UDISE CODE: 09670804504 | BOARD: BASIC SHIKSHA PARISHAD U.P.', 25, 71, { align: 'center' });

                                // 🏛️ 4. बैंड टाइटल
                                doc.rect(25, 100, doc.page.width - 50, 24).fillColor('#F1F5F9').fill();
                                doc.fillColor(mainColor).fontSize(10.5).font('Helvetica-Bold').text('OFFICIAL TEACHER APPOINTMENT & JOINING LETTER', 25, 107, { align: 'center' });

                                // 🏛️ 5. टीचर इंफॉर्मेशन टेबल ग्रिड
                                const gridTop = 135;
                                doc.rect(25, gridTop, doc.page.width - 50, 185).lineWidth(0.5).strokeColor('#CBD5E1').stroke();

                                let rowY = gridTop + 8;
                                const drawRow = (label, value, isBoldVal = false) => {
                                    doc.font('Helvetica-Bold').fontSize(9).fillColor('#475569').text(label, 35, rowY);
                                    doc.font(isBoldVal ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5).fillColor(isBoldVal ? mainColor : '#0F172A').text(safePdfText(value, 'N/A'), 220, rowY);
                                    doc.moveTo(25, rowY + 15).lineTo(doc.page.width - 25, rowY + 15).strokeColor('#E2E8F0').stroke();
                                    rowY += 21;
                                };

                                drawRow('Teacher Full Name :', teacherName, true);
                                drawRow('Teacher ID / Username :', teacherId, true);
                                drawRow('Login Password :', teacherPass, true);
                                drawRow('Assigned Class :', teacherClass, true);
                                drawRow('Subject Assigned :', teacherSub);
                                drawRow('Designation / Post :', teacherDesig);
                                drawRow('Contact Number :', teacherPhone);
                                drawRow('Date of Joining :', todayDate);

                                // 🏛️ 6. रूल्स एंड गाइडलाइंस सेक्शन
                                const rulesTop = gridTop + 195;
                                doc.rect(25, rulesTop, doc.page.width - 50, 20).fillColor(mainColor).fill();
                                doc.fillColor('#FFFFFF').fontSize(10).font('Helvetica-Bold').text('TEACHER PORTAL GUIDELINES & RESPONSIBILITIES', 35, rulesTop + 5);

                                doc.fillColor('#334155').fontSize(8.5).font('Helvetica');
                                const rulesText = 
                                    `1. Attendance & Timetable: Please log in to your Teacher Portal at https://jrdschool.in using your Username and Password.\n` +
                                    `2. Daily Class Activity: Record student daily attendance, upload homework assignments, and submit exam marks regularly.\n` +
                                    `3. Code of Conduct: Maintain utmost discipline, academic standards, and moral guidance for student welfare.\n` +
                                    `4. Official System ID: Keep your login password confidential. Any system activity from your account is your responsibility.`;

                                doc.text(rulesText, 35, rulesTop + 28, { width: doc.page.width - 70, align: 'left', lineGap: 4 });

                                // 🏛️ 7. डिक्लेरेशन और सिग्नेचर
                                const footerY = doc.page.height - 110;
                                doc.rect(25, footerY, doc.page.width - 50, 32).fillColor('#F8FAFC').fill();
                                doc.fillColor('#334155').fontSize(8).font('Helvetica-Oblique').text(
                                    'Declaration: Welcome to J.R.D. Public School family! We look forward to your valuable contribution towards excellence in education for session 2026-27.',
                                    32, footerY + 8, { width: doc.page.width - 64, align: 'justify' }
                                );

                                const sigY = doc.page.height - 55;
                                doc.fillColor('#0F172A').fontSize(8.5).font('Helvetica-Bold');
                                doc.text('Teacher Signature', 35, sigY);
                                doc.text('Admission / HR In-Charge', 240, sigY);
                                doc.text('Principal / Official Seal', doc.page.width - 150, sigY, { align: 'right' });

                                doc.end();
                            });
                        }

                        // व्हाट्सएप पर PDF प्रेषित करें
                        await sock.sendMessage(jid, {
                            document: pdfBuffer,
                            mimetype: 'application/pdf',
                            fileName: `Joining_Letter_${safePdfText(item.name, 'Teacher')}.pdf`,
                            caption: `🏫 *J.R.D. PUBLIC SCHOOL (MARUI, VARANASI)*\n📄 आदरणीय *${item.name || 'शिक्षक'}* जी का आधिकारिक नियुक्ति पत्र (Joining Letter PDF) संलग्न है।`
                        });
                        console.log(`✅ Teacher Official Joining PDF (${item.name}) सफलतापूर्वक भेजा गया!`);

                    } catch (pErr) {
                        console.error("❌ Teacher PDF बनाने/भेजने में त्रुटि:", pErr.message);
                    }
                }
                    // 🎯 D1. SERVVIDYA PERSONAL AI TUTOR (SCORE CARD SS + TUTOR TEXT + SWARA VOICE)
                else if (item.type === 'SERVVIDYA_TUTOR_REPORT') {
                    const caption = String(item.message || '').trim();
                    let sentImg = false;

                    if (item.imageBase64 && String(item.imageBase64).length > 200) {
                        try {
                            const cleanB64 = String(item.imageBase64).replace(/^data:image\/\w+;base64,/, '');
                            const imgBuf = Buffer.from(cleanB64, 'base64');
                            if (caption.length > 0 && caption.length <= 1000) {
                                await sock.sendMessage(jid, { image: imgBuf, caption });
                            } else {
                                await sock.sendMessage(jid, { image: imgBuf, caption: '🏆 *ServVidya — Official Score Card*' });
                                if (caption) {
                                    await new Promise(r => setTimeout(r, 1200));
                                    await sock.sendMessage(jid, { text: caption });
                                }
                            }
                            sentImg = true;
                        } catch (imgErr) {
                            console.error('⚠️ ServVidya SS send error:', imgErr.message);
                        }
                    }

                    if (!sentImg && caption) {
                        await sock.sendMessage(jid, { text: caption });
                    }

                    if (item.voiceText && String(item.voiceText).trim().length > 0) {
                        await new Promise(r => setTimeout(r, 1400));
                        try { await sock.sendPresenceUpdate('recording', jid); } catch (e) {}
                        const audioBuffer = await generateHindiVoiceNote(item.voiceText);
                        try { await sock.sendPresenceUpdate('paused', jid); } catch (e) {}
                        if (audioBuffer) {
                            await sock.sendMessage(jid, { audio: audioBuffer, mimetype: 'audio/ogg; codecs=opus', ptt: true });
                        }
                    }
                }
                 // 🎯 D2. TEACHER, STUDENT ATTENDANCE & ONLINE PAYMENT ALERT (TEXT + SWARA AI VOICE)
else if (item.type === 'ATTENDANCE_ALERT' || item.type === 'SUBJECT_MARKS_ALERT' || item.type === 'EXAM_ABSENT_ALERT' || item.type === 'STUDENT_ATTENDANCE' || item.type === 'TEACHER_ATTENDANCE' || item.type === 'ADMIN_PAYMENT_NOTIFICATION' || item.action === 'ONLINE_PAYMENT_ALERT') {
    if (item.message && item.message.trim().length > 0) {
        await sock.sendMessage(jid, { text: item.message });
        await new Promise(res => setTimeout(res, 1200));
    }

    if (item.voiceText && item.voiceText.trim().length > 0) {
        const audioBuffer = await generateHindiVoiceNote(item.voiceText);
        if (audioBuffer) {
            await sock.sendMessage(jid, { 
                audio: audioBuffer, 
                mimetype: 'audio/ogg; codecs=opus', 
                ptt: true 
            });
        }
    }
}

// 🎯 E. BROADCAST (VOICE / PDF / TEXT) — [NATIONAL LEVEL STABLE & DYNAMIC ENGINE]
    else {
                    if (item.isCustomText || String(item.type || '').toUpperCase() === 'CUSTOM_TEXT') {
                        const customBody = String(item.message || item.rawText || '').trim().split('{name}').join(item.name || 'अभिभावक');
                        if (customBody.length > 0) {
                            try { await sock.sendPresenceUpdate('composing', jid); } catch (e) {}
                            await new Promise(r => setTimeout(r, 800));
                            try { await sock.sendPresenceUpdate('paused', jid); } catch (e) {}
                            await sock.sendMessage(jid, { text: customBody });
                        }
                    } else {
                    const msgType = String(item.msgType || item.type || 'TEXT').toUpperCase();
                    const textBody = (item.message && item.message.trim().length > 0) ? item.message : (item.rawText || '');
                    const cleanRawText = item.rawText || item.message || '';
                    const noticeHeading = item.noticeTitle || 'OFFICIAL NOTICE / आवश्यक सूचना';
                    const recipientName = item.name || item.studentName || 'अभिभावक / शिक्षक';
                    const todayStr = item.date || new Date().toLocaleDateString('en-GB');

                    // 🎯 1. लाइव टाइपिंग सिमुलेशन (Demonstration & Anti-Ban Indicator)
                    try {
                        await sock.sendPresenceUpdate('composing', jid);
                        await new Promise(r => setTimeout(r, 1500));
                        await sock.sendPresenceUpdate('paused', jid);
                    } catch (presenceErr) {}

                    // 🎙️ 1. VOICE BROADCAST (Swara Neural HD Voice)
                    if (msgType === 'VOICE') {
                        const voiceScript = (item.voiceText && item.voiceText.trim().length > 0)
                            ? item.voiceText
                            : `आदरणीय ${recipientName} जी, सादर प्रणाम। जे आर डी पब्लिक स्कूल मरुई द्वारा आवश्यक सूचना: ${cleanRawText}। धन्यवाद!`;

                        let audioBuffer = null;
                        try {
                            audioBuffer = await generateHindiVoiceNote(voiceScript);
                        } catch (vErr) {
                            console.error(`⚠️ Voice generation error for ${item.number}:`, vErr.message);
                        }

                        if (audioBuffer) {
                            await sock.sendMessage(jid, { 
                                audio: audioBuffer, 
                                mimetype: 'audio/ogg; codecs=opus', 
                                ptt: true 
                            });
                        } else {
                            // फॉलबैक: यदि ऑडियो रेंडर न हो पाए तो टेक्स्ट डिलीवर करें
                            await sock.sendMessage(jid, { text: textBody });
                        }
                    }
                    // 📄 2. PDF NOTICE BROADCAST (Official A4 Letterhead Engine)
                    else if (msgType === 'PDF' || msgType === 'DOCUMENT') {
                        let pdfBuffer = null;
                        try {
                            pdfBuffer = await buildOfficialNoticePdfBuffer(noticeHeading, cleanRawText, recipientName, todayStr);
                        } catch (pErr) {
                            console.error(`⚠️ PDF build error for ${item.number}:`, pErr.message);
                        }

                        if (pdfBuffer) {
                            await sock.sendMessage(jid, {
                                document: pdfBuffer,
                                mimetype: 'application/pdf',
                                fileName: item.fileName || `JRD_Notice_${Date.now()}.pdf`,
                                caption: textBody
                            });
                        } else {
                            // फॉलबैक: पीडीएफ न बनने की स्थिति में टेक्स्ट भेजें
                            await sock.sendMessage(jid, { text: textBody });
                        }
                    }
                                     // 💬 3. TEXT BROADCAST (Full VIP School Template)
                    else {
                        if (textBody && textBody.trim().length > 0) {
                            await sock.sendMessage(jid, { text: textBody });
                        }
                    }
                    } // ← isCustomText ke else ka band
                } // ← E. BROADCAST ke else ka band (yeh wala missing tha)
            } else {
                throw new Error('WhatsApp सॉकेट तैयार नहीं था, पुनः प्रयास के लिए रखा गया');
            } // if (sock && ...) बंद
        } catch (err) {
            sendFailed = true;
            console.error(`❌ [त्रुटि] ऑटो संदेश विफल (${item.number}):`, err.message);
        } finally {
            messageQueue.shift();
           if (sendFailed) {
                item._retries = (item._retries || 0) + 1;
                if (!skipRetry && item._retries <= 2) {
                    console.log(`🔄 पुनः प्रयास (${item._retries}/2) के लिए कतार में वापस डाला: ${item.number}`);
                    messageQueue.push(item);
                } else {
                    failedAlertsLog.push({
                        time: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
                        number: item.number,
                        name: item.studentName || item.name || '',
                        type: item.type,
                        reason: failReason || '3 प्रयासों के बाद विफल'
                    });
                    if (failedAlertsLog.length > 100) failedAlertsLog.shift();
                    console.error(`🛑 संदेश विफल (${failReason || '3 प्रयास'}): ${item.number} (${item.studentName || item.name || ''})`);
                }
            }
            saveQueueToDisk();

            // PDF के सारे संदेश निपटने पर फ़ाइल हटाएँ
            if (item.filePath && item.type === 'BROADCAST_FILE' && !messageQueue.some(q => q.filePath === item.filePath)) {
                try { fs.unlinkSync(item.filePath); } catch (e) {}
            }

            // 🎯 गैप कतार खाली होने पर भी लगेगा, ताकि एक-एक करके आए संदेश भी तेज़ न जाएँ
            if (!skipRetry) {
                const isFee = item.type === 'FEE_REMINDER_COMBO';
                let waitTime = isFee ? randSec(QUEUE_CFG.feeMin, QUEUE_CFG.feeMax) : randSec(QUEUE_CFG.gapMin, QUEUE_CFG.gapMax);
                if (++sentInBatch >= QUEUE_CFG.batchSize) {
                    waitTime = randSec(QUEUE_CFG.pauseMin, QUEUE_CFG.pauseMax);
                    sentInBatch = 0;
                }
                console.log(`⏱️ [${item.type}] पूरा। अगला अंतराल ${Math.round(waitTime / 1000)} सेकंड (पेंडिंग: ${messageQueue.length})`);
                await new Promise(res => setTimeout(res, waitTime));
            }
        }
    } // while (messageQueue.length > 0) बंद
    isProcessingQueue = false;
} // processQueue फ़ंक्शन बंद
app.post('/enqueue-message', (req, res) => {
    const body = req.body || {};
    const targetPhone = body.number || body.phone || body.mobile || body.to;

    if (!targetPhone) {
        return res.status(400).json({ status: 'error', message: 'Missing phone/number field' });
    }

    const stData = body.studentData || {};
    const fStruct = body.feeStructure || {};

   messageQueue.push({
        number: targetPhone.toString(),
        message: body.message || "",
        type: body.type || body.action || 'GENERAL',
        msgType: body.msgType || body.type || 'TEXT',
        rawText: body.rawText || body.message || '',
        noticeTitle: body.noticeTitle || '',
        action: body.action || body.type || '',
        name: body.name || body.teacher_name || body.student_name || body.studentName || stData.name || '',
        studentName: body.studentName || body.name || body.student_name || stData.name || '',
        className: body.className || body.class || stData.class || '',
        fromClass: body.fromClass || body.from_class || stData.from_class || '',
        session: body.session || body.session_year || stData.session_year || '2026-27',
        rid: body.rid || body.receipt_no || '',
        scholarNo: body.scholarNo || body.scholar_no || body.enroll || stData.scholar_no || stData.enroll || '',
        enroll: body.enroll || stData.enroll || body.scholarNo || '',
        fatherName: body.fatherName || body.father || stData.father || '',
        motherName: body.motherName || body.mother || stData.mother || '',
        studentType: body.studentType || body.student_type || body.status || stData.type || 'REGULAR',
        paid: body.paid || body.amount || 0,
        totalAmount: body.totalAmount || fStruct.grand_total || fStruct.total_amount || 0,
        feeStructure: Object.keys(fStruct).length > 0 ? fStruct : body,
        voiceText: body.voiceText || '',
        // 🟢 टीचर वेलकम ऑडियो और पीडीएफ हेतु जोड़े गए पैरामीटर्स
        audio_url: body.audio_url || body.voice_url || '',
        pdf_url: body.pdf_url || body.document_url || '',
        fileName: body.fileName || '',
        filename: body.filename || body.pdf_name || `Joining_Letter_${body.teacher_id || 'Teacher'}.pdf`,
        upiLink: body.upiLink || '',
        qrUrl: body.qrUrl || '',
       imageBase64: body.imageBase64 || '',
        date: body.date || '',
        timestamp: body.timestamp || '',
        details: body.details || '',
        breakdown: Array.isArray(body.breakdown) ? body.breakdown : []
    });
  saveQueueToDisk();
    processQueue();

    return res.status(200).json({ status: 'queued', queue_length: messageQueue.length });
});
// 🚀 ENTERPRISE BULK QUEUE: Poori class ka marks data ek sath lekar memory queue me daalega
app.post('/enqueue-bulk-marks', (req, res) => {
    try {
        const list = req.body?.students || [];
        console.log(`📥 [Bulk Route Hit] Total items received: ${list.length}`);

        if (!Array.isArray(list) || list.length === 0) {
            return res.status(400).json({ status: 'ERROR', message: 'No students data found' });
        }

        let queuedCount = 0;
        list.forEach(item => {
            const rawPhone = item.phone || item.number || item.mobile;
            if (!rawPhone) return;

            // 🎯 Phone number ko strictly clean karein aur 91 ensure karein
            let formattedNumber = rawPhone.toString().replace(/[^0-9]/g, '');
            if (formattedNumber.length === 10) formattedNumber = '91' + formattedNumber;

            messageQueue.push({
                number: formattedNumber,
                message: item.message || "",
                voiceText: item.voiceText || "",
                type: item.type || "SUBJECT_MARKS_ALERT",
                name: item.name || item.studentName || ""
            });
            queuedCount++;
        });

        console.log(`✅ [Bulk Marks Engine] ${queuedCount} alerts queued. Total Queue Length: ${messageQueue.length}`);

        // Background asynchronous queue start
        saveQueueToDisk();    
        processQueue();

        return res.status(200).json({ 
            status: 'SUCCESS', 
            queued: queuedCount, 
            total_pending: messageQueue.length 
        });
    } catch (err) {
        console.error('❌ Bulk Marks Queue Error:', err.message);
        return res.status(500).json({ status: 'ERROR', message: err.message });
    }
});
app.post('/send-whatsapp', (req, res) => {
    const body = req.body || {};
    const targetPhone = body.number || body.phone || body.mobile || body.to;
    const message = body.message;

    if (!targetPhone || !message || !String(message).trim()) {
        return res.status(400).json({ status: 'error', message: 'Missing params' });
    }

    const formattedNumber = normalizeIndianPhone(targetPhone.toString());
    if (!formattedNumber) {
        return res.status(400).json({ status: 'error', message: 'Invalid phone number' });
    }

    const lockedText = String(message);
    messageQueue.push({
        number: formattedNumber,
        message: lockedText,
        rawText: lockedText,
        type: 'CUSTOM_TEXT',
        msgType: 'CUSTOM_TEXT',
        isCustomText: true,
        qrUrl: '',
        upiLink: '',
        voiceText: '',
        name: body.name || body.studentName || ''
    });

    saveQueueToDisk();
    processQueue();

    return res.status(200).json({
        status: 'success',
        queued: true,
        queue_length: messageQueue.length
    });
});

function renderBotAdminPage(title, contentHtml, refreshSec = 0) {
    const refreshMeta = refreshSec > 0 ? `<meta http-equiv="refresh" content="${refreshSec}">` : '';
    return `<!doctype html>
<html lang="hi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${refreshMeta}
<title>${title} | J.R.D. Public School ERP</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}
  body{min-height:100vh;background:linear-gradient(145deg,#09192F 0%,#16325C 100%);display:flex;align-items:center;justify-content:center;padding:16px;color:#0F172A}
  .card{width:100%;max-width:430px;background:#fff;border-radius:22px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.45);text-align:center}
  .hdr{background:linear-gradient(135deg,#0F294A,#1D4ED8);color:#fff;padding:24px 18px 20px}
  .badge{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:700;padding:4px 12px;border-radius:999px;margin-bottom:10px;letter-spacing:.5px}
  .badge-ok{background:rgba(34,197,94,.2);color:#86efac;border:1px solid rgba(134,239,172,.45)}
  .badge-warn{background:rgba(250,204,21,.2);color:#fde047;border:1px solid rgba(253,224,71,.45)}
  .badge-info{background:rgba(56,189,248,.2);color:#bae6fd;border:1px solid rgba(186,230,253,.45)}
  .hdr h1{font-size:19px;font-weight:800;letter-spacing:.3px}
  .hdr p{font-size:12px;color:#dbeafe;margin-top:4px}
  .body{padding:24px 20px}
  .qr-box{display:inline-block;padding:14px;background:#f8fafc;border:2px dashed #cbd5e1;border-radius:18px;margin:10px 0 14px}
  .qr-box img{width:250px;height:250px;display:block;border-radius:10px;background:#fff;padding:6px;box-shadow:0 4px 14px rgba(15,41,74,.1)}
  .steps{text-align:left;background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:12px 14px;font-size:12.5px;color:#334155;line-height:1.65;margin-bottom:18px}
  .steps b{color:#0F294A}
  .status-icon{font-size:52px;margin-bottom:10px}
  .title{font-size:18px;font-weight:800;color:#0F294A;margin-bottom:6px}
  .sub{font-size:13px;color:#475569;line-height:1.5;margin-bottom:18px}
  .btn{display:inline-block;width:100%;padding:12px 16px;border-radius:12px;font-size:13.5px;font-weight:700;text-decoration:none;transition:opacity .15s}
  .btn:hover{opacity:.92}
  .btn-primary{background:linear-gradient(90deg,#0F294A,#1D4ED8);color:#fff;box-shadow:0 6px 16px rgba(29,78,216,.28)}
  .btn-danger{background:#fef2f2;color:#dc2626;border:1px solid #fecaca;margin-top:10px}
  .spinner{width:42px;height:42px;border:4px solid #e2e8f0;border-top-color:#1D4ED8;border-radius:50%;margin:10px auto 16px;animation:spin 1s linear infinite}
  @keyframes spin{to{transform:rotate(360deg)}}
  .ftr{background:#f1f5f9;border-top:1px solid #e2e8f0;padding:11px;font-size:11px;color:#64748B;font-weight:600}
</style>
</head>
<body>
  <div class="card">
    <div class="hdr">
      <h1>🏫 J.R.D. PUBLIC SCHOOL</h1>
      <p>Official WhatsApp ERP Gateway • Marui, Varanasi</p>
    </div>
    <div class="body">${contentHtml}</div>
    <div class="ftr">🔒 Secured Admin Console • J.R.D. Digital ERP</div>
  </div>
</body>
</html>`;
}

app.get('/qr', async (req, res) => {
    const safeKey = encodeURIComponent(String(req.query.key || ''));

    if (isBotReady) {
        return res.send(renderBotAdminPage('Connected', `
            <span class="badge badge-ok">● LIVE &amp; CONNECTED</span>
            <div class="status-icon">✅</div>
            <div class="title">WhatsApp Bot सक्रिय है</div>
            <p class="sub">J.R.D. VIP ERP व्हाट्सएप बोट सफलतापूर्वक कनेक्टेड है और सभी अलर्ट व रसीद सेवाएँ सुचारू रूप से चल रही हैं।</p>
            <a class="btn btn-primary" href="/queue-status?key=${safeKey}">📊 Live Queue Status देखें</a>
            <a class="btn btn-danger" href="/reset-qr?key=${safeKey}" onclick="return confirm('क्या आप वाकई मौजूदा WhatsApp सेशन को लॉगआउट करके नया QR बनाना चाहते हैं?')">🔄 Force Reset Session (Logout)</a>
        `));
    }

    if (!currentQrCode) {
        return res.send(renderBotAdminPage('Generating QR...', `
            <span class="badge badge-info">⏳ INITIALIZING</span>
            <div class="spinner"></div>
            <div class="title">QR Code तैयार हो रहा है...</div>
            <p class="sub">कृपया प्रतीक्षा करें, यह पेज हर 4 सेकंड में अपने आप रिफ्रेश होगा।</p>
            <a class="btn btn-primary" href="/qr?key=${safeKey}">🔄 अभी Refresh करें</a>
        `, 4));
    }

    const qrImageUrl = await QRCode.toDataURL(currentQrCode, { width: 300, margin: 1 });
    res.send(renderBotAdminPage('Scan WhatsApp QR', `
        <span class="badge badge-warn">📷 SCAN REQUIRED</span>
        <div class="qr-box">
            <img src="${qrImageUrl}" alt="WhatsApp QR Code"/>
        </div>
        <div class="steps">
            <b>कनेक्ट करने की विधि:</b><br>
            1. अपने फ़ोन में <b>WhatsApp</b> खोलें।<br>
            2. ऊपर <b>⋮ (Menu) → Linked Devices → Link a Device</b> चुनें।<br>
            3. ऊपर दिए गए QR कोड को स्कैन करें।
        </div>
        <a class="btn btn-danger" href="/reset-qr?key=${safeKey}" onclick="return confirm('नया QR Code बनाने के लिए सेशन रीसेट करें?')">🔄 नया QR Code बनाएँ (Force Reset)</a>
    `, 20));
});

app.get('/reset-qr', (req, res) => {
    const safeKey = encodeURIComponent(String(req.query.key || ''));
    forceClearAuthFolder();
    isBotReady = false;
    isConnecting = false;
    currentQrCode = '';
    setTimeout(() => startBot(true), 1000);
    res.send(renderBotAdminPage('Session Reset', `
        <span class="badge badge-info">🧹 SESSION CLEARED</span>
        <div class="status-icon">🔄</div>
        <div class="title">पुराना सेशन साफ़ हो गया</div>
        <p class="sub">नया WhatsApp सेशन प्रारंभ किया जा रहा है। 3 सेकंड में आप अपने आप QR पेज पर पहुँच जाएंगे।</p>
        <a class="btn btn-primary" href="/qr?key=${safeKey}">📷 /qr पेज खोलें</a>
    `, 0).replace('</head>', `<meta http-equiv="refresh" content="3;url=/qr?key=${safeKey}"></head>`));
});
app.get('/clear-lid-cache', (req, res) => {
    try {
        if (fs.existsSync(LID_MAP_FILE)) {
            fs.unlinkSync(LID_MAP_FILE);
            lidPhoneMap = {};
            return res.send('✅ LID cache cleared.');
        }
        res.send('ℹ️ Cache file already absent.');
    } catch (e) {
        res.status(500).send('❌ Error: ' + e.message);
    }
});

app.get('/test-voice2', async (req, res) => {
    const out = { steps: [] };
    const log = (s) => out.steps.push(s);
    try {
        const { EdgeTTS } = await import('edge-tts-universal');
        log('import OK');
        const tts = new EdgeTTS('नमस्ते, यह जांच है।', 'hi-IN-SwaraNeural');
        const result = await tts.synthesize();
        const mp3 = Buffer.from(await result.audio.arrayBuffer());
        log('MP3 bytes: ' + mp3.length);
        log(mp3.length > 1000 ? '✅ TTS OK' : '❌ audio khali');
    } catch (e) {
        log('❌ FAIL: ' + e.message);
    }
    res.json(out);
});
// 🔧 VOICE DEBUG ROUTE: browser mein /test-voice kholo
app.get('/test-voice', async (req, res) => {
    const out = { steps: [] };
    const log = (s) => out.steps.push(s);

    try {
        try { log('msedge-tts version: ' + require('msedge-tts/package.json').version); } catch (e) { log('version padh nahi paya'); }
        log('ffmpegPath: ' + (ffmpegPath || 'NULL'));

        // STEP 1: TTS
        const tts = new MsEdgeTTS();
        await tts.setMetadata(HINDI_FEMALE_VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
        log('setMetadata OK');

        const r = await tts.toStream('नमस्ते, यह जांच है।');
        const stream = (r && r.audioStream) ? r.audioStream : r;
        log('toStream OK, keys: ' + Object.keys(r || {}).join(','));

        const chunks = [];
        await new Promise((resolve, reject) => {
            const t = setTimeout(() => reject(new Error('timeout 20s')), 20000);
            stream.on('data', c => chunks.push(Buffer.from(c)));
            stream.on('end', () => { clearTimeout(t); resolve(); });
            stream.on('close', () => { clearTimeout(t); resolve(); });
            stream.on('error', e => { clearTimeout(t); reject(e); });
        });
        const mp3 = Buffer.concat(chunks);
        log('MP3 bytes: ' + mp3.length);
        if (mp3.length < 1000) throw new Error('MP3 khali aaya');

        // STEP 2: ffmpeg
        const mp3Path = path.join(os.tmpdir(), 'test_voice.mp3');
        const oggPath = path.join(os.tmpdir(), 'test_voice.ogg');
        fs.writeFileSync(mp3Path, mp3);
        await new Promise((resolve, reject) => {
            ffmpeg(mp3Path).noVideo().audioCodec('libopus').audioChannels(1)
                .audioFrequency(48000).audioBitrate('32k').format('ogg')
                .on('end', resolve).on('error', reject).save(oggPath);
        });
        log('OGG bytes: ' + fs.statSync(oggPath).size);
        log('✅ SAB OK: voice ban rahi hai');
    } catch (e) {
        log('❌ FAIL: ' + e.message);
    }
    res.json(out);
});
app.get('/pay', (req, res) => {
    const esc = s => String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const am = Math.max(1, parseInt(req.query.am, 10) || 1);
    const pa = SCHOOL_UPI_ID;
    const pn = SCHOOL_PAYEE_NAME;
    const st = req.query.st || 'Student';
    const tn = req.query.tn || 'JRD School Fee';

    const params = `pa=${encodeURIComponent(pa)}&pn=${encodeURIComponent(pn)}&am=${am}&cu=INR&tn=${encodeURIComponent(tn)}`;
    const genericUpi = `upi://pay?${params}`;
    const qrImg = `https://api.qrserver.com/v1/create-qr-code/?size=400x400&margin=16&color=0F294A&bgcolor=FFFFFF&data=${encodeURIComponent(genericUpi)}`;

    res.send(`<!doctype html>
<html lang="hi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>💳 PAY ₹${am}/- | ${esc(pn)}</title>
<meta property="og:type" content="website">
<meta property="og:title" content="💳 PAY NOW — ₹${am}/- | J.R.D. Public School">
<meta property="og:description" content="Official Verified Fee Checkout for ${esc(st)}. Pay via GPay, PhonePe, Paytm, Navi, Super.money & more.">
<meta property="og:image" content="${esc(qrImg)}">
<meta name="theme-color" content="#0F294A">
<style>
  *{box-sizing:border-box;margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}
  body{min-height:100vh;background:linear-gradient(145deg,#09192F 0%,#16325C 100%);display:flex;align-items:center;justify-content:center;padding:14px}
  .card{width:100%;max-width:430px;background:#fff;border-radius:24px;overflow:hidden;box-shadow:0 25px 60px rgba(0,0,0,.45);text-align:center}
  .hdr{background:linear-gradient(135deg,#0F294A,#1D4ED8);color:#fff;padding:22px 16px 18px}
  .badge{display:inline-flex;align-items:center;gap:5px;background:rgba(34,197,94,.2);color:#86efac;border:1px solid rgba(134,239,172,.45);font-size:11px;font-weight:700;padding:4px 12px;border-radius:999px;margin-bottom:8px;letter-spacing:.4px}
  .hdr h1{font-size:19px;font-weight:800;letter-spacing:.3px}
  .hdr p{font-size:12px;color:#dbeafe;margin-top:3px}
  .body{padding:18px 16px 20px}
  .stu{background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:10px 12px;font-size:12px;color:#64748b;margin-bottom:14px}
  .stu b{color:#0F294A;font-size:15px;display:block;margin-top:2px;letter-spacing:.2px}
  .amt-lbl{font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:.8px;font-weight:700}
  .amt{font-size:40px;font-weight:900;color:#0F294A;margin:2px 0 14px}
  .primary-btn{display:block;width:100%;padding:14px;background:linear-gradient(90deg,#16a34a,#15803d);color:#fff;text-decoration:none;border-radius:14px;font-size:15px;font-weight:800;box-shadow:0 8px 20px rgba(22,163,74,.32);margin-bottom:14px;border:none;cursor:pointer}
  .sec-title{font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.6px;margin-bottom:10px;text-align:left}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-bottom:16px}
  .app-btn{display:flex;align-items:center;justify-content:center;gap:6px;padding:12px 8px;border-radius:12px;text-decoration:none;font-size:13px;font-weight:800;color:#fff;box-shadow:0 4px 12px rgba(0,0,0,.12);border:none;cursor:pointer;transition:transform .1s}
  .app-btn:active{transform:scale(.97)}
  .gpay{background:#1a73e8}
  .phonepe{background:#5f259f}
  .paytm{background:#00baf2}
  .navi{background:#111827}
  .super{background:#4f46e5}
  .airtel{background:#dc2626}
  .amazon{background:#f59e0b;color:#111}
  .bhim{background:#0f766e}
  .qr-wrap{border:1.5px dashed #cbd5e1;border-radius:16px;padding:12px;background:#f8fafc;display:inline-block;width:100%}
  .qr-wrap img{width:170px;height:170px;display:block;margin:0 auto;border-radius:10px;background:#fff;padding:6px;box-shadow:0 4px 12px rgba(0,0,0,.08)}
  .qr-cap{font-size:11.5px;color:#475569;margin-top:7px;font-weight:600}
  .dl-btn{display:inline-block;margin-top:9px;padding:8px 16px;background:#0F294A;color:#fff;font-size:12px;font-weight:700;border-radius:10px;text-decoration:none;cursor:pointer;border:none}
  .ftr{background:#f1f5f9;border-top:1px solid #e2e8f0;padding:11px;font-size:11px;color:#475569;font-weight:600}
</style>
</head>
<body>
  <div class="card">
    <div class="hdr">
      <div class="badge">✔ VERIFIED SCHOOL GATEWAY</div>
      <h1>${esc(pn)}</h1>
      <p>Instant &amp; Secure UPI Fee Checkout</p>
    </div>
    <div class="body">
      <div class="stu">Student Name<b>${esc(st)}</b></div>
      <div class="amt-lbl">Total Payable Amount</div>
      <div class="amt">₹${am.toLocaleString('en-IN')}/-</div>

      <a class="primary-btn" href="${esc(genericUpi)}">⚡ Pay via Any Installed UPI App</a>

      <div class="sec-title">Or Select Direct UPI App</div>
      <div class="grid">
        <button class="app-btn gpay" onclick="openUpi('com.google.android.apps.nbu.paisa.user','tez://upi/pay')">🔵 Google Pay</button>
        <button class="app-btn phonepe" onclick="openUpi('com.phonepe.app','phonepe://pay')">🟣 PhonePe</button>
        <button class="app-btn paytm" onclick="openUpi('net.one97.paytm','paytmmp://pay')">🔷 Paytm</button>
        <button class="app-btn navi" onclick="openUpi('com.naviapp','upi://pay')">⚫ Navi UPI</button>
        <button class="app-btn super" onclick="openUpi('money.super.payments','upi://pay')">⚡ Super.money</button>
        <button class="app-btn airtel" onclick="openUpi('com.myairtelapp','upi://pay')">🔴 Airtel Pay</button>
        <button class="app-btn amazon" onclick="openUpi('in.amazon.mShop.android.shopping','upi://pay')">🟡 Amazon Pay</button>
        <button class="app-btn bhim" onclick="openUpi('in.org.npci.upiapp','bhim://pay')">🟢 BHIM UPI</button>
      </div>

      <div class="qr-wrap">
        <img id="qrImg" src="${esc(qrImg)}" alt="School UPI QR">
        <div class="qr-cap">Scan QR from any UPI App or Gallery</div>
        <button class="dl-btn" onclick="downloadQr()">⬇️ Download QR Code</button>
      </div>
    </div>
    <div class="ftr">🔒 100% Direct Bank Transfer • J.R.D. Public School, Marui</div>
  </div>

<script>
  var upiParams = ${JSON.stringify(params)};
  var isAndroid = /Android/i.test(navigator.userAgent);

  function openUpi(pkg, iosScheme) {
    if (isAndroid) {
      window.location.href = 'intent://pay?' + upiParams + '#Intent;scheme=upi;package=' + pkg + ';end';
    } else {
      window.location.href = iosScheme + '?' + upiParams;
    }
  }

  function downloadQr() {
    var url = document.getElementById('qrImg').src;
    fetch(url)
      .then(function(r) { return r.blob(); })
      .then(function(blob) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'JRD_Fee_QR_${am}.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
      })
      .catch(function() { window.open(url, '_blank'); });
  }
</script>
</body>
</html>`);
});
// 📊 लाइव क्यू मॉनिटर (/queue-status खोलकर देखें कितने मैसेज बाकी हैं)
app.get('/queue-status', (req, res) => {
    res.json({
        bot_ready: isBotReady,
        processing: isProcessingQueue,
        pending_count: messageQueue.length,
        next_student: messageQueue[0] ? (messageQueue[0].studentName || messageQueue[0].name || messageQueue[0].number) : 'None',
        failed_count: failedAlertsLog.length,
        failed_list: failedAlertsLog
    });
});
app.get('/', (req, res) => {
    res.send(`JRD WhatsApp Bot Status: ${isBotReady ? 'Connected ✅' : 'Waiting for QR scan ⏳'}`);
});

// ⚡ Self-Ping Interval (Server को एक्टिव रखने हेतु)
setInterval(() => {
    https.get('https://mp7k2cqazf71-production-noqbsigv.us-central1.suga.run/', (res) => {
        res.resume(); // 🧹 सॉकेट और मेमोरी लीक से 100% सुरक्षा
        console.log('⚡ Self-Ping successful');
    }).on('error', (err) => {
        console.error('❌ Self-Ping error:', err.message);
    });
}, 4 * 60 * 1000);

// 🧹 हर 6 घंटे में कैश सफाई (24/7 सर्वर पर RAM लीक से सुरक्षा)
setInterval(() => {
    msgRetryCounterCache.clear();
    const now = Date.now();
    for (const [k, exp] of pausedChats.entries()) {
        if (now >= exp) pausedChats.delete(k);
    }
}, 6 * 60 * 60 * 1000);

// 🎙️ TEACHER & STUDENT LIVE ATTENDANCE API WITH 1-31 QUOTES
app.post('/send-attendance', async (req, res) => {
    const body = req.body || {};
    const targetPhone = body.number || body.phone || body.mobile;
    const name = body.name || body.teacher_name || 'शिक्षक';
    const status = (body.status || 'PRESENT').toString().toUpperCase().trim();
    const className = body.class || body.class_name || '';
    const type = body.type || 'STUDENT_ATTENDANCE';
    const attType = (body.attendance_type || body.att_type || 'IN').toString().toUpperCase().trim();

    if (!targetPhone) {
        return res.status(400).json({ status: 'error', message: 'Missing phone number' });
    }

    let rawTime = String(body.time || body.in_time || body.out_time || '').trim();
    let cleanTime = '';

    if (rawTime.includes('1899') || rawTime.includes('GMT') || rawTime.includes('T') || rawTime === '' || rawTime === '--') {
        cleanTime = new Date().toLocaleTimeString('en-US', {
            timeZone: 'Asia/Kolkata',
            hour: '2-digit',
            minute: '2-digit',
            hour12: true
        });
    } else {
        cleanTime = rawTime;
    }

    let todayStr = new Date().toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    });

    const dayOfMonth = parseInt(new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric' }), 10) || 1;
    const todayInQuote = inQuotes[dayOfMonth] || inQuotes[1];
    const todayOutQuote = outQuotes[dayOfMonth] || outQuotes[1];

    try {
       let formattedNumber = targetPhone.toString().replace(/[^0-9]/g, '');
        if (formattedNumber.length === 10) formattedNumber = '91' + formattedNumber;
        const jid = formattedNumber + '@s.whatsapp.net';

        let messageText = "";
        let voiceScriptText = "";

        if (type === 'TEACHER_ATTENDANCE') {
            if (status === 'ABSENT' || status === 'A') {
                messageText = `🏫 *J.R.D. PUBLIC SCHOOL, मरुई*\n📅 *दिनांक:* ${todayStr}\n━━━━━━━━━━━━━━━━━━━━━━━\n⚠️ *अनुपस्थिति सूचना (TEACHER ABSENT)*\n\nआदरणीय *${name}* जी,\nआज विद्यालय में आपकी स्थिति **अनुपस्थित (ABSENT)** दर्ज की गई है।\n\n_कृपया अपनी नियमित उपस्थिति बनाए रखें ताकि पठन-पाठन सुचारू रूप से चल सके।_\n━━━━━━━━━━━━━━━━━━━━━━━\n– Er. Sarvesh Verma (Management)`;
                voiceScriptText = `नमस्ते! आदरणीय ${name} जी, जे आर डी पब्लिक स्कूल मरुई प्रबंधन द्वारा सूचित किया जाता है कि आज विद्यालय में आपकी स्थिति अनुपस्थित दर्ज की गई है। कृपया अपनी नियमित उपस्थिति बनाए रखें ताकि पठन-पाठन सुचारू रूप से चल सके। धन्यवाद!`;
            } else if (attType === 'OUT') {
                messageText = `🏫 *J.R.D. PUBLIC SCHOOL, मरुई*\n📅 *दिनांक:* ${todayStr}\n━━━━━━━━━━━━━━━━━━━━━━━\n🚩 *शिक्षक प्रस्थान (OUT-TIME)*\n\nआदरणीय *${name}* जी,\n\n🕒 *प्रस्थान समय:* ${cleanTime}\n🏁 *स्थिति:* कार्य दिवस पूर्ण ✅\n\n🌺 *आज का आभार संदेश:*\n_"${todayOutQuote}"_\n━━━━━━━━━━━━━━━━━━━━━━━\n– JRD Management`;
                voiceScriptText = `नमस्ते! आदरणीय ${name} जी, जे आर डी पब्लिक स्कूल मरुई में आपका आज का प्रस्थान समय ${cleanTime} बजे सफलतापूर्वक दर्ज कर लिया गया है। ${todayOutQuote} धन्यवाद!`;
            } else if (attType === 'IN') {
                messageText = `🏫 *J.R.D. PUBLIC SCHOOL, मरुई*\n📅 *दिनांक:* ${todayStr}\n━━━━━━━━━━━━━━━━━━━━━━━\n📋 *शिक्षक उपस्थिति (IN-TIME)*\n\nआदरणीय *${name}* जी,\nविद्यालय में आपका हार्दिक स्वागत है!\n\n🕒 *आगमन समय:* ${cleanTime}\n✅ *स्थिति:* PRESENT (उपस्थित)\n\n💭 *आज का प्रेरणादायी विचार:*\n_"${todayInQuote}"_\n━━━━━━━━━━━━━━━━━━━━━━━\n– JRD Management`;
                voiceScriptText = `नमस्ते! आदरणीय ${name} जी, जे आर डी पब्लिक स्कूल मरुई परिवार में आपका हार्दिक स्वागत है। आपका आगमन समय ${cleanTime} बजे दर्ज हो गया है। ${todayInQuote} आपका दिन शुभ हो!`;
            } else {
                messageText = `🏫 *J.R.D. PUBLIC SCHOOL, मरुई*\n📅 *दिनांक:* ${todayStr}\n━━━━━━━━━━━━━━━━━━━━━━━\n✅ *उपस्थिति सूचना (PRESENT)*\n\nआदरणीय *${name}* जी,\nआज विद्यालय में आपकी उपस्थिति (**PRESENT**) दर्ज कर ली गई है।\n\n💭 *आज का विचार:*\n_"${todayInQuote}"_\n━━━━━━━━━━━━━━━━━━━━━━━\n– JRD Management`;
                voiceScriptText = `नमस्ते! आदरणीय ${name} जी, जे आर डी पब्लिक स्कूल मरुई में आज आपकी उपस्थिति सफलतापूर्वक दर्ज कर ली गई है। ${todayInQuote} धन्यवाद!`;
            }
       } else {
            // 🎯 1. स्टेटस को साफ-सुथरा ट्रिम करना (ताकि स्पेस की वजह से फेल न हो)
            const cleanSt = String(status || '').trim().toLowerCase();
            
            // 🎯 2. लीव और एब्सेंट की पक्की पहचान
            const isLeave  = (cleanSt === 'leave' || cleanSt === 'l' || cleanSt.indexOf('अवकाश') !== -1 || cleanSt.indexOf('leave') !== -1);
            const isAbsent = !isLeave && (cleanSt === 'absent' || cleanSt === 'a' || cleanSt.indexOf('अनुपस्थित') !== -1);

            // क्लास से फालतू शब्द साफ करना
            const cleanClass = String(className || '')
                .replace(/class/gi, '')
                .replace(/कक्षा/gi, '')
                .replace(/th|st|nd|rd/gi, '')
                .trim() || className;

            const todayStudentQuote = (typeof studentQuotes !== 'undefined' && studentQuotes[dayOfMonth]) ? studentQuotes[dayOfMonth] : "परिश्रम ही सफलता की असली कुंजी है।";
            const todayAbsentQuote  = (typeof absentQuotes !== 'undefined' && absentQuotes[dayOfMonth]) ? absentQuotes[dayOfMonth] : "नियमितता ही सफलता की नींव है।";
            const todayLeaveQuote   = (typeof leaveQuotes !== 'undefined' && leaveQuotes[dayOfMonth]) ? leaveQuotes[dayOfMonth] : "स्वास्थ्य और विश्राम भी जीवन की ऊर्जा को बनाए रखने के लिए आवश्यक है।";

            if (isLeave) {
                // 🏖️ 1. LEAVE TEXT (टेक्स्ट में पूरा विचार जाएगा)
                messageText = `🏫 *J.R.D. PUBLIC SCHOOL, मरुई*\n` +
                              `📅 *दिनांक:* ${todayStr}\n` +
                              `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                              `🏖️ *दैनिक अवकाश सूचना (LEAVE)*\n\n` +
                              `आदरणीय अभिभावक जी,\n` +
                              `सादर प्रणाम।\n\n` +
                              `आपको सादर सूचित किया जाता है कि आपके प्रिय पाल्य:\n\n` +
                              `👤 *विद्यार्थी:* *${name}*\n` +
                              `📚 *कक्षा:* ${cleanClass}\n` +
                              `📊 *स्थिति:* स्वीकृत अवकाश (LEAVE) 🏖️\n\n` +
                              `का आज का अवकाश प्रार्थना-पत्र विद्यालय रिकॉर्ड में दर्ज/स्वीकृत कर लिया गया है।\n\n` +
                              `📖 *आज का विचार:*\n` +
                              `_"${todayLeaveQuote}"_\n\n` +
                              `👉 _कृपया अवकाश अवधि में भी बच्चे के नियमित स्वाध्याय एवं गृहकार्य पर विशेष ध्यान दें।_\n` +
                              `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                              `– JRD Management`;

                // 🎙️ 2. LEAVE VOICE (बिना भारी कोटेशन के साफ़ और डायरेक्ट स्क्रिप्ट - कभी फेल नहीं होगी)
                voiceScriptText = `नमस्ते! आदरणीय अभिभावक जी, सादर प्रणाम। जे आर डी पब्लिक स्कूल मरुई द्वारा सूचित किया जाता है कि आपके प्रिय पाल्य ${name}, कक्षा ${cleanClass}, का आज का अवकाश विद्यालय रिकॉर्ड में स्वीकृत कर लिया गया है। कृपया घर पर बच्चे के स्वाध्याय पर ध्यान दें। धन्यवाद!`;

            } else if (isAbsent) {
                // 🔴 ABSENT TEXT
                messageText = `🏫 *J.R.D. PUBLIC SCHOOL, मरुई*\n` +
                              `📅 *दिनांक:* ${todayStr}\n` +
                              `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                              `⚠️ *दैनिक उपस्थिति सूचना (ABSENT)*\n\n` +
                              `आदरणीय अभिभावक जी,\n` +
                              `सादर प्रणाम।\n\n` +
                              `आपको अत्यंत विनम्रतापूर्वक सूचित किया जाता है कि आपके प्रिय पाल्य:\n\n` +
                              `👤 *विद्यार्थी:* *${name}*\n` +
                              `📚 *कक्षा:* ${cleanClass}\n` +
                              `📊 *स्थिति:* अनुपस्थित (ABSENT) ❌\n\n` +
                              `आज विद्यालय में उपस्थित नहीं हैं।\n\n` +
                              `📖 *आज का अनुशासन विचार:*\n` +
                              `_"${todayAbsentQuote}"_\n\n` +
                              `✍️ *विशेष आग्रह:*\n` +
                              `_कृपया पाल्य के विद्यालय न आने का उचित कारण विद्यालय कार्यालय में अवश्य सूचित करने का कष्ट करें ताकि इनकी निरंतर पढ़ाई प्रभावित न हो।_\n` +
                              `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                              `– JRD Management`;

                // 🎙️ ABSENT VOICE
                voiceScriptText = `नमस्ते! आदरणीय अभिभावक जी, सादर प्रणाम। जे आर डी पब्लिक स्कूल मरुई द्वारा सूचित किया जाता है कि आपके प्रिय पाल्य ${name}, कक्षा ${cleanClass}, आज विद्यालय में अनुपस्थित हैं। कृपया अनुपस्थिति का कारण विद्यालय कार्यालय में सूचित करें। धन्यवाद!`;

            } else {
                // 🟢 PRESENT TEXT & VOICE
                messageText = `🏫 *J.R.D. PUBLIC SCHOOL, मरुई*\n` +
                              `📅 *दिनांक:* ${todayStr}\n` +
                              `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                              `✅ *दैनिक उपस्थिति सूचना (PRESENT)*\n\n` +
                              `आदरणीय अभिभावक जी,\n` +
                              `सादर प्रणाम।\n\n` +
                              `हमें आपको सूचित करते हुए अत्यंत हर्ष हो रहा है कि आपके प्रिय पाल्य:\n\n` +
                              `👤 *विद्यार्थी:* *${name}*\n` +
                              `📚 *कक्षा:* ${cleanClass}\n` +
                              `📊 *स्थिति:* उपस्थित (PRESENT) ✅\n\n` +
                              `आज विद्यालय में समय से उपस्थित हैं।\n\n` +
                              `📖 *आज का प्रेरक विचार:*\n` +
                              `_"${todayStudentQuote}"_\n\n` +
                              `👉 _कृपया घर पर भी इनके दैनिक अध्ययन एवं गृहकार्य पर विशेष ध्यान दें।_\n` +
                              `━━━━━━━━━━━━━━━━━━━━━━━\n` +
                              `– JRD Management`;

                voiceScriptText = `आदरणीय अभिभावक जी, सादर प्रणाम। जे आर डी पब्लिक स्कूल में आज आपके प्रिय पाल्य ${name}, कक्षा ${cleanClass}, समय से उपस्थित हैं। आज का प्रेरक विचार: ${todayStudentQuote}। कृपया घर पर भी इनके नियमित अध्ययन और गृहकार्य पर ध्यान दें। धन्यवाद!`;
            }
        }

      // 🎯 सीधे भेजने के बजाय सेफ कतार (Queue) में पुश करें
        messageQueue.push({
            number: targetPhone.toString(),
            name: name,
            message: messageText,
            voiceText: voiceScriptText,
            type: 'ATTENDANCE_ALERT',
            attendance_id: body.attendance_id || null
        });

        saveQueueToDisk();
        processQueue();

        return res.status(200).json({ status: 'success', message: 'Attendance message queued safely' });
    } catch (error) {
        console.error('❌ Attendance sending error:', error.message);
        return res.status(500).json({ status: 'error', message: error.toString() });
    }
});
// ═══════════════════════════════════════════════════════════════════════════
// 📖 J.R.D. SMART BOOK STUDIO — NEURAL TTS + AI LESSON + PRONOUNCE + DOUBT
// ═══════════════════════════════════════════════════════════════════════════
const BOOK_TTS_CACHE_DIR = path.join(os.tmpdir(), 'jrd_book_tts_cache');
if (!fs.existsSync(BOOK_TTS_CACHE_DIR)) fs.mkdirSync(BOOK_TTS_CACHE_DIR, { recursive: true });

const BOOK_VOICES = {
  hi_male: 'hi-IN-MadhurNeural',
  hi_female: 'hi-IN-SwaraNeural',
  en_male: 'en-IN-PrabhatNeural',
  en_female: 'en-IN-NeerjaNeural'
};

// ✅ चारों फ्रंटएंड वॉइस प्रीसेट्स + हिंदी वॉइस की सुरक्षित व्हाइटलिस्ट
const ALLOWED_BOOK_VOICES = new Set([
  'en-IN-NeerjaNeural',
  'en-IN-PrabhatNeural',
  'en-GB-SoniaNeural',
  'en-US-GuyNeural',
  'hi-IN-SwaraNeural',
  'hi-IN-MadhurNeural'
]);

const bookClean = t => String(t || '').replace(/[*_~`#>]/g, '').replace(/[<&]/g, ' ').replace(/\s+/g, ' ').trim();
const bookCachePath = (voice, clean) => path.join(BOOK_TTS_CACHE_DIR, crypto.createHash('md5').update(`${voice}|${clean}`).digest('hex') + '.mp3');

// 🛡️ Live Auto-Discovery Groq Helper (70B मॉडल को पहली प्राथमिकता + 30 min Cache)
let cachedBookModels = [];
let cachedBookModelsAt = 0;

async function getLiveBookModels() {
  if (cachedBookModels.length && (Date.now() - cachedBookModelsAt < 30 * 60 * 1000)) {
    return cachedBookModels;
  }
  const live = await getAvailableGroqModels_();
  const score = m => {
    if (/llama-3\.3-70b-versatile/i.test(m)) return 0;
    if (/llama-4|llama-3\.1-70b|qwen.*32b/i.test(m)) return 1;
    if (/llama.*versatile|llama-3\.1-8b|mixtral/i.test(m)) return 2;
    return 3;
  };
  const sorted = live.sort((a, b) => score(a) - score(b));
  if (sorted.length) {
    cachedBookModels = sorted;
    cachedBookModelsAt = Date.now();
    console.log('🤖 Active Groq Book Models:', sorted.slice(0, 5).join(', '));
  }
  return cachedBookModels;
}

async function groqBookChat(payload, timeoutMs = 20000) {
  const rawCandidates = await getLiveBookModels();
  const candidates = rawCandidates.filter(m =>
    !/guard|whisper|audio|tts|embed|vision|safeguard|orpheus|8b|7b|llama-3\.3-70b-versatile/i.test(m)
  );
  if (!candidates.length) throw new Error('Koi bhi active Groq chat model nahi mila');

  let lastErr;
  for (const model of candidates) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        return await axios.post('https://api.groq.com/openai/v1/chat/completions', {
          ...payload,
          model
        }, {
          headers: { Authorization: `Bearer ${GROQ_API_KEY}`, 'Content-Type': 'application/json' },
          timeout: timeoutMs
        });
      } catch (e) {
        lastErr = e;
        const st = e.response?.status;
        if (st === 429 && attempt === 1) {
          await new Promise(r => setTimeout(r, 700));
          continue;
        }
        if (st === 404 || st === 400 || st === 429 || st === 503) break;
        throw e;
      }
    }
  }
  throw lastErr;
}

let ttsActive = 0;
const ttsQueue = [];
async function withTtsSlot(fn) {
  if (ttsActive >= 3) await new Promise(r => ttsQueue.push(r));
  ttsActive++;
  try { return await fn(); } finally {
    ttsActive--;
    const n = ttsQueue.shift();
    if (n) n();
  }
}

async function synthMp3(voice, clean) {
  // 1. Primary: MsEdgeTTS (Fast & Stable)
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const tts = new MsEdgeTTS();
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
      const out = await tts.toStream(clean);
      const stream = out?.audioStream || out;
      const chunks = [];
      await new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error('MsEdgeTTS timeout')), 6500);
        stream.on('data', c => chunks.push(Buffer.from(c)));
        stream.on('end', () => { clearTimeout(t); res(); });
        stream.on('close', () => { clearTimeout(t); res(); });
        stream.on('error', e => { clearTimeout(t); rej(e); });
      });
      const buf = Buffer.concat(chunks);
      if (buf.length > 500) return buf;
    } catch (e) {
      console.warn(`MsEdgeTTS attempt ${attempt} failed:`, e.message);
    }
  }

  // 2. Secondary Fallback: edge-tts-universal (4s fast timeout)
  try {
    const { EdgeTTS } = await import('edge-tts-universal');
    const r = await Promise.race([
      new EdgeTTS(clean, voice).synthesize(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('edge-tts-universal timeout')), 4000))
    ]);
    const buf = Buffer.from(await r.audio.arrayBuffer());
    if (buf.length > 500) return buf;
  } catch (e) {
    console.warn('edge-tts-universal fallback failed:', e.message);
  }

  throw new Error('Neural TTS unavailable right now');
}
const bookInflight = new Map();
function ensureBookClip(voice, clean) {
  const file = bookCachePath(voice, clean);
  if (fs.existsSync(file)) return Promise.resolve(file);
  let p = bookInflight.get(file);
  if (!p) {
    p = withTtsSlot(async () => {
      const buf = await synthMp3(voice, clean);
      const tmp = file + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, file);
      return file;
    }).finally(() => bookInflight.delete(file));
    bookInflight.set(file, p);
  }
  return p;
}
// 1. Neural Voice Stream (चारों वॉइस + सिंगल लेटर उच्चारण सपोर्ट के साथ)
app.get('/api/book-tts', async (req, res) => {
  try {
    const rawText = String(req.query.text || '').slice(0, 600);
    let clean = bookClean(rawText);
    if (!clean) return res.status(400).send('Missing text');

    const lang = String(req.query.lang || 'hi').toLowerCase() === 'en' ? 'en' : 'hi';
    const gender = String(req.query.gender || 'male').toLowerCase() === 'female' ? 'female' : 'male';
    const reqVoice = String(req.query.voice || '').trim();

    const selectedVoice = ALLOWED_BOOK_VOICES.has(reqVoice)
      ? reqVoice
      : BOOK_VOICES[`${lang}_${gender}`];
      
    const file = await ensureBookClip(selectedVoice, clean);
    res.sendFile(file, {
      headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=86400' }
    }, err => { if (err && !res.headersSent) res.status(500).end(); });
  } catch (err) {
    console.error('❌ /api/book-tts error:', err.message);
    res.status(500).json({ status: 'ERROR', message: err.message });
  }
});
async function synthSentenceWithTimings(voice, clean) {
  const hash = crypto.createHash('md5').update(`sent|${voice}|${clean}`).digest('hex');
  const mp3File = path.join(BOOK_TTS_CACHE_DIR, `${hash}.mp3`);
  const metaFile = path.join(BOOK_TTS_CACHE_DIR, `${hash}.json`);

  if (fs.existsSync(mp3File) && fs.existsSync(metaFile)) {
    return { hash, words: JSON.parse(fs.readFileSync(metaFile, 'utf8')) };
  }

  let mp3Buf = null;
  const words = [];

  // Primary: MsEdgeTTS with WordBoundary Timestamps
  try {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, {
      wordBoundaryEnabled: true
    });
    const out = await tts.toStream(clean);
    const audioStream = out?.audioStream || out;
    const metaStream = out?.metadataStream;

    const audioChunks = [];
    const metaPromises = [];

    if (metaStream) {
      metaPromises.push(new Promise((res) => {
        metaStream.on('data', (chunk) => {
          try {
            const parsed = JSON.parse(chunk.toString('utf8'));
            const list = parsed?.Metadata || [];
            for (const m of list) {
              if (m.Type === 'WordBoundary' && m.Data) {
                const startMs = Math.round((m.Data.Offset || 0) / 10000);
                const durMs = Math.round((m.Data.Duration || 0) / 10000);
                words.push({
                  text: m.Data.text?.Text || '',
                  startMs,
                  endMs: startMs + durMs
                });
              }
            }
          } catch (e) {}
        });
        metaStream.on('end', res);
        metaStream.on('close', res);
        metaStream.on('error', res);
      }));
    }

    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('Sentence TTS timeout')), 8000);
      audioStream.on('data', c => audioChunks.push(Buffer.from(c)));
      audioStream.on('end', () => { clearTimeout(t); res(); });
      audioStream.on('close', () => { clearTimeout(t); res(); });
      audioStream.on('error', e => { clearTimeout(t); rej(e); });
    });

    await Promise.all(metaPromises);
    const buf = Buffer.concat(audioChunks);
    if (buf.length > 500) mp3Buf = buf;
  } catch (e) {
    console.warn('Sentence boundary TTS fallback:', e.message);
  }

  // Fallback agar boundary TTS fail ho
  if (!mp3Buf) {
    mp3Buf = await synthMp3(voice, clean);
  }

  fs.writeFileSync(mp3File, mp3Buf);
  fs.writeFileSync(metaFile, JSON.stringify(words));
  return { hash, words };
}

// Full-sentence audio + timestamps endpoint
app.post('/api/book-sentence-audio', async (req, res) => {
  try {
    const clean = bookClean(String(req.body?.text || '').slice(0, 600));
    if (!clean) return res.status(400).json({ status: 'ERROR', message: 'Missing text' });

    const lang = String(req.body?.lang || 'en').toLowerCase() === 'en' ? 'en' : 'hi';
    const gender = String(req.body?.gender || 'female').toLowerCase() === 'female' ? 'female' : 'male';
    const reqVoice = String(req.body?.voice || '').trim();
    const selectedVoice = ALLOWED_BOOK_VOICES.has(reqVoice) ? reqVoice : BOOK_VOICES[`${lang}_${gender}`];

    const data = await withTtsSlot(() => synthSentenceWithTimings(selectedVoice, clean));
    return res.json({
      status: 'SUCCESS',
      audioUrl: `/api/book-audio-file/${data.hash}.mp3`,
      words: data.words
    });
  } catch (err) {
    console.error('❌ /api/book-sentence-audio error:', err.message);
    return res.status(500).json({ status: 'ERROR', message: err.message });
  }
});

// Cached MP3 file serve karne ka route
app.get('/api/book-audio-file/:file', (req, res) => {
  const safe = String(req.params.file || '').replace(/[^a-f0-9.]/gi, '');
  const fullPath = path.join(BOOK_TTS_CACHE_DIR, safe);
  if (!fs.existsSync(fullPath)) return res.status(404).end();
  res.sendFile(fullPath, {
    headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=86400' }
  });
});
// नए लेटर-बाय-लेटर + फुल वर्ड फ्लो के हिसाब से प्री-वॉर्म
async function prewarmBookAudio(parsed, mode) {
  const mainLang = (mode === 'en_spell' || mode === 'sci') ? 'en' : 'hi';
  const defaultEnVoice = BOOK_VOICES.en_female;
  const defaultHiVoice = BOOK_VOICES.hi_female;
  const jobs = new Set();
  const add = (voice, text) => { const c = bookClean(text); if (c) jobs.add(JSON.stringify([voice, c])); };

  for (const s of parsed.sentences || []) {
    add(mainLang === 'en' ? defaultEnVoice : defaultHiVoice, s.text);
    add(defaultHiVoice, s.hindi_meaning);
    if (mainLang === 'en') {
      for (const w of String(s.text || '').split(/\s+/)) {
        const c = w.replace(/[^a-zA-Z]/g, '');
        if (!c) continue;
        add(defaultEnVoice, c);
        for (const ch of c.toUpperCase().split('')) {
         add(defaultEnVoice, ch === 'A' ? 'ey' : ch);
        }
      }
    }
  }
  await Promise.all([...jobs].map(j => {
    const [v, t] = JSON.parse(j);
    return ensureBookClip(v, t).catch(() => {});
  }));
}

// 2. AI Lesson Builder (Hindi Matra Fixer + Sentence-by-Sentence Teaching Script)
app.post('/api/book-prepare', async (req, res) => {
  try {
    const rawText = String(req.body?.text || '').trim().slice(0, 3500);
    const mode = String(req.body?.mode || 'en_spell').trim();
    const title = String(req.body?.title || 'Lesson').trim();
    if (!rawText) return res.status(400).json({ status: 'ERROR', message: 'Text khali hai' });
    if (!GROQ_API_KEY) return res.status(500).json({ status: 'ERROR', message: 'GROQ_API_KEY missing' });

    const prompt = `You are an expert Indian school teacher preparing an interactive audio-visual lesson for students.
Mode: ${mode} (en_spell = English with spelling & Hindi meaning, hi = Hindi story/lesson with broken matras fixed, sa_hi = Sanskrit with simple Hindi meaning, sci = Science with key terms & Hindi explanation).
Title: ${title}

Tasks:
1. If the input text has broken Hindi/Devanagari matras or extra spaces from PDF extraction (like "क ि त ा ब" or "ह ै"), fix them into clean proper Unicode Hindi/Sanskrit.
2. Cover the ENTIRE input text, one entry per sentence, do not skip or summarize any part.
3. Return ONLY valid JSON (no markdown, no backticks) in this exact schema:
{
  "cleaned_text": "full clean text",
  "sentences": [
    {
      "text": "The exact sentence in original language",
      "hindi_meaning": "Simple warm Hindi explanation a teacher speaks to children (e.g. 'बच्चों, इसका मतलब है...')",
      "key_words": [
        { "word": "important word", "spelling": "T - H - I - S (for English) or simple meaning (for Hindi/Sanskrit/Science)", "pronounce": "Hindi phonetic guide like 'दिस'" }
      ]
    }
  ]
}

Input Text:
${rawText}`;

    const aiRes = await groqBookChat({
      messages: [
        { role: 'system', content: 'Return strictly valid JSON only. No markdown fences.' },
        { role: 'user', content: prompt }
      ],
      temperature: 0.2,
      max_tokens: 6000,
      response_format: { type: 'json_object' }
    }, 25000);

    const rawJson = aiRes.data?.choices?.[0]?.message?.content || '{}';
    const parsed = JSON.parse(rawJson);
    setImmediate(() => prewarmBookAudio(parsed, mode).catch(() => {}));
    return res.json({ status: 'SUCCESS', data: parsed });
  } catch (err) {
    console.error('❌ /api/book-prepare error:', err.response?.data?.error?.message || err.message);
    return res.status(500).json({ status: 'ERROR', message: err.message });
  }
});

// 3. Student 1-Tap "Sir, Ye Line Samjha Do" Doubt Solver
app.post('/api/book-doubt', async (req, res) => {
  try {
    const sentence = String(req.body?.sentence || '').trim();
    const question = String(req.body?.question || 'Is line ko aasaan bhasha me samjha dijiye').trim();
    const mode = String(req.body?.mode || 'en_spell');
    if (!sentence) return res.status(400).json({ status: 'ERROR', message: 'Sentence missing' });

    const aiRes = await groqBookChat({
      messages: [
        { role: 'system', content: 'Tum ek pyaare aur anubhavi Indian school teacher ho. Bachche ko 2-3 chhoti, aasaan Hindi lines me real-life example ke saath samjhao. Koi markdown symbols (*, #) mat lagao.' },
        { role: 'user', content: `Subject Mode: ${mode}\nLine: "${sentence}"\nStudent Question: ${question}` }
      ],
      temperature: 0.35
    }, 15000);

    const answer = (aiRes.data?.choices?.[0]?.message?.content || '').trim();
    return res.json({ status: 'SUCCESS', answer });
  } catch (err) {
    console.error('❌ /api/book-doubt error:', err.response?.data?.error?.message || err.message);
    return res.status(500).json({ status: 'ERROR', message: err.message });
  }
});

const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const GEMINI_BOOK_MODEL = (process.env.GEMINI_BOOK_MODEL || 'gemini-3.5-flash-lite').trim();

async function geminiBookJson(systemText, userText, timeoutMs = 15000) {
  if (!GEMINI_API_KEY) throw new Error('GEMINI_API_KEY missing');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_BOOK_MODEL}:generateContent`;

  const res = await axios.post(url, {
    systemInstruction: { parts: [{ text: systemText }] },
    contents: [{ role: 'user', parts: [{ text: userText }] }],
    generationConfig: {
      temperature: 0.0,
      responseMimeType: 'application/json'
    }
  }, {
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': GEMINI_API_KEY
    },
    timeout: timeoutMs
  });

  const text = res.data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  return String(text).trim();
}

// 🚀 In-Memory Server Cache (Valid Entries Only)
const BOOK_PRON_CACHE = new Map();
const BOOK_TRANS_CACHE = new Map();

function setBoundedCache(map, key, val, maxSize = 5000) {
  map.set(key, val);
  if (map.size > maxSize) {
    map.delete(map.keys().next().value);
  }
}

// 🧹 Optional Cache Clear Route (जब भी चाहें कैश साफ़ करने के लिए)
app.get('/api/book-clear-cache', (req, res) => {
  BOOK_PRON_CACHE.clear();
  BOOK_TRANS_CACHE.clear();
  return res.json({ status: 'SUCCESS', message: 'Book pronunciation & translation cache cleared' });
});
app.get('/api/book-health', async (req, res) => {
  const report = {
    gemini_key_type: GEMINI_API_KEY ? (GEMINI_API_KEY.startsWith('AQ.') ? 'Vertex_AQ' : 'AIStudio_AIza') : 'MISSING',
    gemini_status: 'NOT_TESTED',
    groq_status: GROQ_API_KEY ? 'KEY_SET' : 'MISSING'
  };
  if (GEMINI_API_KEY) {
    try {
      const out = await geminiBookJson('Return JSON {"ok":true,"hi":"नमस्ते"}', 'test', 8000);
      report.gemini_status = 'LIVE_OK';
      report.sample = out;
    } catch (e) {
      report.gemini_status = 'FAILED';
      report.gemini_error = e.response?.data?.error?.message || e.message;
    }
  }
  res.json(report);
});
// 4. Dynamic English-to-Hindi Exact Pronunciation (Gemini Primary + Auto-Discovered Live Groq Fallback)
app.post('/api/book-pronounce', async (req, res) => {
  try {
    const words = Array.isArray(req.body?.words) ? req.body.words.slice(0, 25) : [];
    const contextText = String(req.body?.context || '').slice(0, 1200);
    if (!words.length) return res.json({ status: 'SUCCESS', map: {} });

    const resultMap = {};
    const missingWords = [];
    for (const rawW of words) {
      const k = String(rawW || '').replace(/[^a-zA-Z]/g, '').toLowerCase();
      if (!k) continue;
      const cached = BOOK_PRON_CACHE.get(k);
      if (cached && cached.p && cached.m) {
        resultMap[k] = cached;
      } else if (!missingWords.includes(k)) {
        missingWords.push(k);
      }
    }

    if (!missingWords.length) {
      return res.json({ status: 'SUCCESS', map: resultMap, cached: true });
    }

    const sysPrompt = `You are an expert Indian English teacher for school students.
Return ONLY a valid JSON object mapping each exact lowercase English word to:
{"p": "exact natural Indian-English pronunciation in Devanagari Hindi", "m": "very short 1-3 word accurate Hindi meaning based on context"}
STRICT RULES:
1. "p" MUST be phonetic pronunciation only in Devanagari Hindi, NEVER its meaning. Example: "about" -> "p":"अबाउट", "m":"के बारे में".
2. "m" MUST be a non-empty simple Hindi meaning in context, NEVER its pronunciation.
3. Never make "p" and "m" identical.
4. Every requested word MUST be present as an exact lowercase key. No markdown, no extra text.`;

    const userMsg = contextText
      ? `Context:\n"${contextText}"\n\nWords:\n${JSON.stringify(missingWords)}`
      : JSON.stringify(missingWords);

    let rawContent = '{}';
    let usedEngine = 'gemini';

    // 1️⃣ Primary: Gemini 2.5 Flash
    if (GEMINI_API_KEY) {
      try {
        rawContent = await geminiBookJson(sysPrompt, userMsg, 15000);
      } catch (gErr) {
        console.warn('⚠️ Gemini pronounce fallback to Live Groq:', gErr.response?.data?.error?.message || gErr.message);
        usedEngine = 'groq_fallback';
      }
    } else {
      usedEngine = 'groq_fallback';
    }

    // 2️⃣ Fallback: Auto-Discovered Live Groq Model (No Hardcoded Dead Model)
    if (usedEngine === 'groq_fallback' && GROQ_API_KEY) {
      const aiRes = await groqBookChat({
        messages: [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: userMsg }
        ],
        temperature: 0.0,
        max_tokens: 1800,
        response_format: { type: 'json_object' }
      }, 15000);
      rawContent = String(aiRes.data?.choices?.[0]?.message?.content || '{}').trim();
    }

    let freshMap = {};
    try {
      freshMap = JSON.parse(rawContent);
    } catch (e) {
      const m = rawContent.match(/\{[\s\S]*\}/);
      if (m) freshMap = JSON.parse(m[0]);
    }

    for (const [k, v] of Object.entries(freshMap || {})) {
      const lk = String(k || '').replace(/[^a-zA-Z]/g, '').toLowerCase();
      if (!lk || !v || typeof v !== 'object') continue;
      const p = String(v.p || '').replace(/[*_#`"]/g, '').trim();
      const m = String(v.m || '').replace(/[*_#`"]/g, '').trim();
      // 🛡️ Sanity Check: शुद्ध देवनागरी उच्चारण हो और p व m एक जैसे न हों
      if (p && /^[\u0900-\u097F\s\-]+$/.test(p) && p.length <= 24 && p !== m) {
        const cleanEntry = { p, m };
        resultMap[lk] = cleanEntry;
        if (m) setBoundedCache(BOOK_PRON_CACHE, lk, cleanEntry, 5000);
      }
    }

    return res.json({ status: 'SUCCESS', engine: usedEngine, map: resultMap });
  } catch (err) {
    console.error('❌ /api/book-pronounce error:', err.response?.data?.error?.message || err.message);
    return res.status(500).json({ status: 'ERROR', message: err.message });
  }
});

// 5A. Pure 1-to-1 Batch Devanagari Translation (Gemini Primary + Live Groq Fallback)
app.post('/api/book-translate-batch', async (req, res) => {
  try {
    const rawLines = Array.isArray(req.body?.lines) ? req.body.lines : [];
    const mode = String(req.body?.mode || 'en_spell');
    const lines = rawLines.slice(0, 40).map(l => String(l || '').trim().slice(0, 500));
    if (!lines.length) return res.status(400).json({ status: 'ERROR', message: 'Lines missing' });

    const out = new Array(lines.length).fill('');
    const missingIdx = [];
    lines.forEach((line, i) => {
      const ck = `${mode}|${line}`;
      if (!line) out[i] = '';
      else if (BOOK_TRANS_CACHE.has(ck)) out[i] = BOOK_TRANS_CACHE.get(ck);
      else missingIdx.push(i);
    });

    if (!missingIdx.length) {
      return res.json({ status: 'SUCCESS', translations: out, cached: true });
    }

    const srcLang = mode === 'sa_hi' ? 'Sanskrit' : 'English';
    const numbered = missingIdx.map((origI, pos) => `${pos + 1}. ${lines[origI]}`).join('\n');
    const sysPrompt = `You are a strict ${srcLang}-to-Hindi school textbook translator.
Translate each numbered line into natural, accurate, pure Devanagari Hindi (देवनागरी हिंदी).
STRICT RULES:
1. Return ONLY a valid JSON object: {"translations": ["लाइन 1 का हिंदी अनुवाद", "लाइन 2 का हिंदी अनुवाद"]}
2. The "translations" array MUST have the exact same length (${missingIdx.length}) and order as the input lines.
3. Translate ONLY the line itself (1 line in -> 1 Hindi line out). NEVER add explanations, examples, lessons, prefixes ("Translation:", "Meaning:", "अर्थ:"), or English/Hinglish words.
4. Keep titles/headings short and accurate in Devanagari (e.g., "12 Maheshwar" -> "12 महेश्वर").
5. Output strictly in clean Devanagari script.`;

    let content = '{}';
    let usedEngine = 'gemini';

    if (GEMINI_API_KEY) {
      try {
        content = await geminiBookJson(sysPrompt, numbered, 20000);
      } catch (gErr) {
        console.warn('⚠️ Gemini batch-translate fallback to Live Groq:', gErr.response?.data?.error?.message || gErr.message);
        usedEngine = 'groq_fallback';
      }
    } else {
      usedEngine = 'groq_fallback';
    }

    if (usedEngine === 'groq_fallback' && GROQ_API_KEY) {
      const aiRes = await groqBookChat({
        messages: [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: numbered }
        ],
        temperature: 0.0,
        max_tokens: 2200,
        response_format: { type: 'json_object' }
      }, 25000);
      content = String(aiRes.data?.choices?.[0]?.message?.content || '{}');
    }

    let parsed = null;
    try { parsed = JSON.parse(content); } catch (e) {
      const a = content.indexOf('{'), b = content.lastIndexOf('}');
      if (a >= 0 && b > a) parsed = JSON.parse(content.slice(a, b + 1));
    }

    const arr = Array.isArray(parsed?.translations) ? parsed.translations : [];
    missingIdx.forEach((origI, pos) => {
      const cleanT = String(arr[pos] || '')
        .replace(/[*_#`"]/g, '')
        .replace(/^\d+\s*[.)]\s*/, '')
        .replace(/^(translation|meaning|hindi|अनुवाद|अर्थ)\s*[:\-]\s*/i, '')
        .split('\n')[0]
        .trim();
      out[origI] = cleanT;
      if (cleanT && /[\u0900-\u097F]/.test(cleanT)) {
        setBoundedCache(BOOK_TRANS_CACHE, `${mode}|${lines[origI]}`, cleanT, 3000);
      }
    });

    return res.json({ status: 'SUCCESS', engine: usedEngine, translations: out });
  } catch (err) {
    console.error('❌ /api/book-translate-batch error:', err.response?.data?.error?.message || err.message);
    return res.status(500).json({ status: 'ERROR', message: err.message });
  }
});

// 5B. Single-Line Pure Devanagari Translation (Gemini Primary + Live Groq Fallback)
app.post('/api/book-translate', async (req, res) => {
  try {
    const text = String(req.body?.text || '').trim().slice(0, 600);
    const mode = String(req.body?.mode || 'en_spell');
    if (!text) return res.status(400).json({ status: 'ERROR', message: 'Text missing' });

    const ck = `${mode}|${text}`;
    if (BOOK_TRANS_CACHE.has(ck)) {
      return res.json({ status: 'SUCCESS', translation: BOOK_TRANS_CACHE.get(ck), cached: true });
    }

    const srcLang = mode === 'sa_hi' ? 'Sanskrit' : 'English';
    const sysPrompt = `Translate this ${srcLang} textbook line into one natural, accurate, pure Devanagari Hindi sentence. Return ONLY JSON: {"translation": "..."}. No examples, no explanation, no Hinglish, no markdown, no labels.`;

    let rawOut = '{}';
    let usedEngine = 'gemini';

    if (GEMINI_API_KEY) {
      try {
        rawOut = await geminiBookJson(sysPrompt, text, 15000);
      } catch (gErr) {
        console.warn('⚠️ Gemini translate fallback to Live Groq:', gErr.response?.data?.error?.message || gErr.message);
        usedEngine = 'groq_fallback';
      }
    } else {
      usedEngine = 'groq_fallback';
    }

    if (usedEngine === 'groq_fallback' && GROQ_API_KEY) {
      const aiRes = await groqBookChat({
        messages: [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: text }
        ],
        temperature: 0.0,
        max_tokens: 250,
        response_format: { type: 'json_object' }
      }, 15000);
      rawOut = String(aiRes.data?.choices?.[0]?.message?.content || '{}');
    }

    let translation = '';
    try {
      translation = String(JSON.parse(rawOut)?.translation || '');
    } catch (e) {
      translation = String(rawOut || '');
    }

    translation = translation
      .replace(/[*_#`"]/g, '')
      .replace(/^(translation|meaning|hindi|अनुवाद|अर्थ)\s*[:\-]\s*/i, '')
      .split('\n')[0]
      .trim();

    if (translation && /[\u0900-\u097F]/.test(translation)) {
      setBoundedCache(BOOK_TRANS_CACHE, ck, translation, 3000);
    }

    return res.json({ status: 'SUCCESS', engine: usedEngine, translation });
  } catch (err) {
    console.error('❌ /api/book-translate error:', err.response?.data?.error?.message || err.message);
    return res.status(500).json({ status: 'ERROR', message: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
    console.log(`JRD VIP ERP Bot running on 0.0.0.0:${PORT}`);
});
const HI_LETTER_NAMES = ['ए','बी','सी','डी','ई','एफ','जी','एच','आई','जे','के','एल','एम','एन','ओ','पी','क्यू','आर','एस','टी','यू','वी','डब्ल्यू','एक्स','वाई','ज़ेड'];
setTimeout(() => {
  ['hi-IN-SwaraNeural', 'hi-IN-MadhurNeural'].forEach(v => {
    HI_LETTER_NAMES.forEach(t => ensureBookClip(v, bookClean(t)).catch(() => {}));
  });
}, 15000);
startBot();
