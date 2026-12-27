import { connect } from "node:net";

// gateway контейнерінің ішінде іске қосылады: қызмет желіден шынымен көріне ме?
const s = connect({ host: process.argv[2]!, port: Number(process.argv[3]), timeout: 2000 });
s.on("connect", () => process.exit(0)).on("error", () => process.exit(1)).on("timeout", () => process.exit(1));
