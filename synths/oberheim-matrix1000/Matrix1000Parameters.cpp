#include "Matrix1000.h"
#include "Matrix1000Patch.h"
#include "MidiHelpers.h"

#include <algorithm>
#include <set>

namespace midikraft {
	namespace {
		constexpr int patchSize = 134;
		constexpr int firstBus = 104;

		bool validPatch(const std::shared_ptr<DataFile>& patch)
		{
			return dynamic_cast<Matrix1000Patch*>(patch.get()) && patch->data().size() == patchSize;
		}

		const Matrix1000ParamDefinition* definition(int id)
		{
			// Stored Matrix1000Param IDs are contiguous and match the Python adaptation.
			const auto& table = Matrix1000ParamDefinition::allDefinitions;
			if (id < 0 || static_cast<size_t>(id) >= table.size() || static_cast<int>(table[id]->id()) != id)
				return nullptr;
			return table[id].get();
		}
	}

	std::vector<ParamDef> Matrix1000::getParameterDefinitions() const
	{
		std::vector<ParamDef> result;
		for (const auto& p : Matrix1000ParamDefinition::allDefinitions) {
			juce::Array<juce::var> values;
			const auto& choices = p->choices();
			if (choices.empty()) {
				values.add(p->minValue());
				values.add(p->maxValue());
			}
			else {
				for (const auto& choice : choices)
					values.add(juce::String(choice.second));
			}
			// The controller field is a SysEx parameter number, not a MIDI CC.
			result.push_back({ p->id(), p->name(), p->description(), choices.empty() ? VALUE : CHOICE, values, {}, {} });
		}
		return result;
	}

	std::vector<ParamVal> Matrix1000::getParameterValues(std::shared_ptr<DataFile> patch, bool onlyActive) const
	{
		if (!validPatch(patch)) return {};
		std::vector<ParamVal> result;
		for (const auto& p : Matrix1000ParamDefinition::allDefinitions) {
			if (onlyActive && !p->isActive(patch.get())) continue;
			int raw;
			if (!p->valueInPatch(*patch, raw)) return {};
			const auto& choices = p->choices();
			const auto label = choices.find(raw);
			result.push_back({ p->id(), label == choices.end() ? juce::var(raw) : juce::var(juce::String(label->second)) });
		}
		return result;
	}

	bool Matrix1000::setParameterValues(std::shared_ptr<DataFile> patch, const std::vector<ParamVal>& changes) const
	{
		if (!validPatch(patch)) return false;
		Matrix1000Patch edited(patch->data(), MidiProgramNumber::invalidProgram());
		for (const auto& change : changes) {
			const auto* p = definition(change.param_id);
			if (!p) return false;
			int raw;
			const auto& choices = p->choices();
			if (change.value.isString()) {
				const auto label = change.value.toString().toStdString();
				auto choice = std::find_if(choices.begin(), choices.end(), [&](const auto& item) { return item.second == label; });
				if (choice == choices.end()) return false;
				raw = choice->first;
			}
			else if (change.value.isInt() || change.value.isInt64()) {
				const auto number = static_cast<juce::int64>(change.value);
				if (number < p->minValue() || number > p->maxValue()) return false;
				raw = static_cast<int>(number);
			}
			else return false;
			p->setInPatch(edited, raw);
		}
		patch->setData(edited.data());
		return true;
	}

	std::vector<MidiMessage> Matrix1000::createSetValueMessages(MidiChannel, std::shared_ptr<DataFile> patch, std::vector<int> ids) const
	{
		if (!validPatch(patch)) return {};
		std::vector<MidiMessage> result;
		std::set<int> sent;
		// Matrix-1000 Owner's Manual pp. 43-44. Each command sends a whole
		// packed parameter or a complete modulation path, independent of channel.
		for (int id : ids) {
			const auto* p = definition(id);
			if (!p) return {};
			const int index = p->sysexIndex();
			if (index >= firstBus) {
				const int bus = (index - firstBus) / 3;
				const int start = firstBus + 3 * bus;
				if (!sent.insert(start).second) continue;
				const auto source = static_cast<uint8>(patch->at(start) & 31);
				const auto signedAmount = static_cast<juce::int8>(patch->at(start + 1));
				const auto dest = static_cast<uint8>(patch->at(start + 2) & 63);
				if (source > 20 || dest > 32 || signedAmount < -64 || signedAmount > 63) return {};
				result.push_back(MidiHelpers::sysexMessage({ 0x10, 0x06, 0x0b, static_cast<uint8>(bus), source,
					static_cast<uint8>(signedAmount & 0x7f), dest }));
			}
			else {
				if (!sent.insert(index).second) continue;
				int raw;
				if (!p->valueInPatch(*patch, raw) || raw < p->minValue() || raw > p->maxValue()) return {};
				const int mask = p->bits() < 0 ? 127 : (1 << p->bits()) - 1;
				result.push_back(MidiHelpers::sysexMessage({ 0x10, 0x06, 0x06, static_cast<uint8>(p->controller()),
					static_cast<uint8>(patch->at(index) & mask) }));
			}
		}
		return result;
	}
}
