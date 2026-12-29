import "../ui/tokens.css";
import "../ui/components.css";
import "./panel.css";
import { mount } from "../ui/mount";
import { Panel } from "./Panel";
import { connectPanel } from "./session";

mount(<Panel />);
void connectPanel();
