import { getThisModuleSetting } from "../../scripts/helpers/modulesettings.mjs";
import { localizeWithPrefix } from "../../scripts/helpers/localization.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api

export class AutoPingConfig extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
        position: {
            width: 900,
            height: 600
        },
        tag: "autopingform",
        window: {
            icon: "fas fa-gear",
            title: "test"
        }
    }

    get title() {
        return "Foundry to Discord: Auto-Ping Mapper Tool"
    }

    static PARTS = {
        autopingform: {
            template: "modules/foundrytodiscord/templates/autoping-config-menu.hbs"
        }
    }

    _prepareContext(options) {
        const autoPingMap = getThisModuleSetting('autoPingMap') ?? {};
        console.log(localizeWithPrefix("foundrytodiscord.logs.autoPingConfigRendering", {}, false), autoPingMap);
        return { autoPingMap };
    }

    _onRender(context, options) {
        const field = (name) => this.element.querySelector(`[name="${name}"]`);

        this.element.querySelector('.add-entry')?.addEventListener("click", async event => {
            event.preventDefault();
            const type = field("type").value;
            const keyword = field("keyword").value.trim();
            const ID = field("ID").value.trim();
            if (!type || !keyword || !ID) {
                ui.notifications.error(localizeWithPrefix("foundrytodiscord.notifications.fillOutAllFields", {}, false));
                return;
            }
            const setting = getThisModuleSetting('autoPingMap');
            setting[keyword] = { type, ID };
            await game.settings.set('foundrytodiscord', 'autoPingMap', setting);
            this.render();
        });

        for (const button of this.element.querySelectorAll('.delete-entry')) {
            button.addEventListener("click", async event => {
                event.preventDefault();
                const setting = getThisModuleSetting('autoPingMap');
                delete setting[button.dataset.keywordPlaceholder];
                await game.settings.set('foundrytodiscord', 'autoPingMap', setting);
                this.render();
            });
        }
    }
}
